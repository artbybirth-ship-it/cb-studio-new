/**
 * Convert to Symbol (F8) and what is inside (frontend/lib/sceneSymbols.ts): the zoom, pan and turn of the row stay outside; inside, the
 * objects stand still; outside nothing looks different.
 *
 * usage: node tools/stage-c/symbol_inside.js
 */
const fs = require("fs"), path = require("path"), assert = require("assert");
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
const s = load("lib/sceneSymbols"), g = load("lib/groupMotion");
let count = 0;
const ok = (value, what) => { assert.ok(value, what); count += 1; };
const near = (a, b, what) => ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`);
const clone = (value) => JSON.parse(JSON.stringify(value));
/** Where the point (px, py) of an object's own art lands on the stage; through the instance when the object is in a symbol. */
const land = (t, px, py) => { const r = t.rotation * Math.PI / 180, x = px * t.scale * (t.stretchX ?? 1), y = py * t.scale * (t.stretchY ?? 1); return [t.x + x * Math.cos(r) - y * Math.sin(r), t.y + x * Math.sin(r) + y * Math.cos(r)]; };
const shown = (data, id, seconds) => {
  const own = data.objects.find((o) => o.id === id);
  if (own) return (px, py) => land(g.resolveObjectTransformAtTime(own, seconds), px, py);
  for (const o of data.objects.filter((item) => item.sceneSymbol)) {
    const def = s.sceneSymbolOf(data.library, o.sceneSymbol), at = shown({ objects: def.objects, library: data.library }, id, s.symbolSeconds(o, def, seconds));
    if (at) return (px, py) => { const [x, y] = at(px, py); return land(g.resolveObjectTransformAtTime(o, seconds), x - def.x, y - def.y); };
  }
  return null;
};
const key = (time, x, y, scale, rotation, more = {}) => ({ id: `k${time}`, time, x, y, scale, rotation, stretchX: 1, stretchY: 1, look: true, tween: { easeIn: 30, easeOut: 60 }, ...more });
const box = { left: 100, top: 100, width: 400, height: 300 };
const make = (data, ids, seconds = 1) => { const before = clone(data), made = s.makeSceneSymbol(data, new Set(ids), "S", box, 5, null, "t1", seconds); return { before, ...made }; };
const same = (before, data, ids, what) => { for (const id of ids) for (const t of [0, 0.5, 1, 1.4, 2, 3]) for (const [px, py] of [[0, 0], [50, 0], [0, 80]]) { const a = shown(before, id, t)(px, py), b = shown(data, id, t)(px, py); near(a[0], b[0], `${what} x at ${t}`); near(a[1], b[1], `${what} y at ${t}`); } };
const still = (def, ids, what) => { for (const id of ids) { const o = def.objects.find((item) => item.id === id), a = g.resolveObjectTransformAtTime(o, 0); for (const t of [0.5, 1, 2, 3]) assert.deepStrictEqual(g.resolveObjectTransformAtTime(o, t), a, `${what}: moves inside`); count += 1; } };

// One object with a zoom, a pan and a turn.
for (const extra of [{}, { type: "prop", assetKind: "symbol", sceneSymbol: "sym-x" }, { startTime: 0.5, actionDurationMs: 4000 }, { stretchX: 1.4 }]) {
  const more = extra.stretchX ? { stretchX: extra.stretchX } : {};
  const data = { background: "", objects: [{ id: "a", type: "character", name: "A", x: 1, y: 2, scale: 0.4, rotation: 5, keyframes: [key(0.5, 300, 200, 0.5, 10, more), key(2, 500, 260, 1.5, 70, more)], ...extra }], library: { symbols: [] } };
  const { before, def, instance } = make(data, ["a"]);
  same(before, data, ["a"], "one object"); still(def, ["a"], "one object"); ok(instance.keyframes.length === 2, "the movement is on the row");
}
// Older keyframes: size and turn are the object's.
{
  const data = { background: "", objects: [{ id: "a", type: "character", name: "A", x: 1, y: 2, scale: 0.4, rotation: 5, keyframes: [{ id: "1", time: 0, x: 10, y: 20, scale: 9 }, { id: "2", time: 2, x: 90, y: 50, scale: 9, tween: false }] }], library: { symbols: [] } };
  const { before, def } = make(data, ["a"]); same(before, data, ["a"], "older keys"); still(def, ["a"], "older keys");
}
// A stretch that changes on the way stays inside; so do two rows moving against each other.
{
  const data = { background: "", objects: [{ id: "a", type: "character", name: "A", x: 0, y: 0, scale: 1, rotation: 0, keyframes: [key(0, 0, 0, 1, 0), key(2, 9, 9, 1, 40, { stretchX: 2 })] }], library: { symbols: [] } };
  const { before, instance } = make(data, ["a"]); same(before, data, ["a"], "stretch"); ok(!instance.keyframes.length, "stretch stays inside");
  const two = { background: "", objects: [{ id: "a", type: "character", name: "A", x: 0, y: 0, scale: 1, rotation: 0, keyframes: [key(0, 0, 0, 1, 0), key(2, 90, 9, 1, 40)] }, { id: "b", type: "background", name: "B", x: 5, y: 5, scale: 1, rotation: 0 }], library: { symbols: [] } };
  const r = make(two, ["a", "b"]); same(r.before, two, ["a", "b"], "two rows"); ok(!r.instance.keyframes.length, "two rows: inside");
}
// A group: the symbol takes its place and its movement.
const motion = { pivotX: 250, pivotY: 180, keyframes: [{ id: "1", time: 0.5, x: 0, y: 0, rotation: 0, scale: 1, tween: { easeIn: 20, easeOut: 0 } }, { id: "2", time: 2, x: 60, y: -30, rotation: 25, scale: 1.8 }] };
const pair = (more = {}) => ["a", "b"].map((id, i) => ({ id, type: "drawing", name: id, x: 200 + i * 90, y: 150, scale: 1, rotation: i * 12, group: "g1", groupName: "G", groupMotion: clone(motion), ...more }));
{
  const data = { background: "", objects: pair(), library: { symbols: [] } };
  const { before, def, instance } = make(data, ["a", "b"]);
  same(before, data, ["a", "b"], "group"); still(def, ["a", "b"], "group");
  ok(def.objects.every((o) => !o.group && !o.groupMotion), "no group inside"); ok(instance.keyframes.length === 2 && instance.x === 250, "the group's movement on the row");
  // Part of a group: the group goes on.
  const part = { background: "", objects: pair(), library: { symbols: [] } }, p = make(part, ["a"]); same(p.before, part, ["a", "b"], "part of a group");
}
// Inside a symbol of drawings its row's movement is not seen, and it is there again outside (also on what was added inside).
{
  const data = { background: "", objects: [...pair({ symbolId: "sym-d" }), { id: "c", type: "text", name: "c", x: 0, y: 0, scale: 1, rotation: 0 }], library: { symbols: [] } };
  const view = s.viewOf(data, null, "g1");
  still({ objects: view.objects }, ["a", "b"], "drawings"); ok(data.objects[0].groupMotion, "the scene's own is untouched");
  view.objects.push({ ...clone(view.objects[0]), id: "n" }); view.objects[0].x = 7;
  const back = s.withView(data, view, null, "g1");
  assert.deepStrictEqual(back.objects.filter((o) => o.group === "g1").map((o) => o.groupMotion), [motion, motion, motion]); ok(back.objects[0].x === 7, "the edit is kept");
  ok(s.viewOf(data, null, null) === data, "nothing entered: the scene itself");
  // A ⌘G group on the scene shows its movement while it is open, as before.
  const plain = { background: "", objects: pair(), library: { symbols: [] } }; ok(s.viewOf(plain, null, "g1") === plain, "a plain group stays as it was");
}
console.log(`symbol_inside: ${count} checks passed`);
