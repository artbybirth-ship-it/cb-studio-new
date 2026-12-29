// Whole-arm swap (lib/armSwap.ts): finding the arms (by names, by joints, by what is picked), following them from layer to layer, and
// placing another pose's movement from the frame shown.
const assert = require("assert");
const a = require("./armSwap.js");
const inst = (item, tx, ty = 0, m0 = 1) => ({ k: "instance", item, symbolType: "graphic", m: [m0, 0, 0, 1, tx, ty], pivot: [0, 0], loop: "loop", first: 0 });
const layer = (name, frames) => ({ name, type: "normal", parent: null, hidden: false, frames });
const held = (el, d = 10) => [{ i: 0, d, elements: [el] }];
const timelines = (poses) => (item) => poses[item] ?? { name: item, length: 1, layers: [] };
const at = (arms, side, timeline, frame) => (arms[side] ? a.armPartsAt(arms[side], timeline, frame).map((p) => [p.role, p.layer]) : null);
const spans = (l) => l.frames.map((k) => `${k.i}+${k.d}${k.tween ? "t" : ""}${k.elements[0] ? ":" + k.elements[0].item + "@" + k.elements[0].m[4] : ""}`).join(" ");
const drawn = (l) => l.frames.reduce((n, k) => { assert.equal(k.i, n, `no hole in ${spans(l)}`); return k.i + k.d; }, 0);

// ---- by name: both sides drawn with "Left" symbols, told apart by place (the character's left is on the viewer's right; not from behind)
const small = { x: -10, y: 0, w: 20, h: 100 };
const named = { name: "Front", length: 10, layers: [
  layer("Left_Hand", held(inst("Left Hand", 30, 200, -1))), layer("Left_Hand", held(inst("Left Hand", 357, 200))),
  layer("Left_forearm", held(inst("Left Forearm", 40, 100, -1))), layer("Left_forearm", held(inst("Left Forearm", 350, 100))),
  layer("Torso", held(inst("Torso", 198, 0))),
  layer("Left_Arm", held(inst("Left Arm", 62, 0, -1))), layer("Left_Arm", held(inst("Left Arm", 341, 0))),
] };
const byName = (back) => a.findArms(timelines({ Front: named }), "Front", {}, (e) => (e.item === "Torso" ? { x: -150, y: 0, w: 300, h: 400 } : small), { back });
let arms = byName(false);
assert.deepEqual(at(arms, "Left", named, 0), [["Shoulder", 6], ["Wrist", 3], ["Hand", 1]]);
assert.deepEqual(at(arms, "Right", named, 0), [["Shoulder", 5], ["Wrist", 2], ["Hand", 0]]);
assert.deepEqual(at(byName(true), "Left", named, 0), [["Shoulder", 5], ["Wrist", 2], ["Hand", 0]]);
assert.equal(arms.torso, 4);

// ---- no names (Dhruv): the same symbols on both sides, hand and forearm on a layer in front of the body from frame 4 to 8
const boxes = { "Symbol 1": { x: -100, y: 0, w: 200, h: 400 }, "Symbol 5": { x: -80, y: -160, w: 160, h: 160 }, "Symbol 40 copy 2": { x: -25, y: -10, w: 50, h: 120 },
  "Symbol 41": { x: -20, y: -10, w: 40, h: 110 }, "Symbol 42 copy": { x: -15, y: -5, w: 30, h: 60 }, "Symbol 13": { x: -35, y: -10, w: 70, h: 220 }, "Symbol 14": { x: -30, y: -10, w: 60, h: 210 }, "Symbol 15": { x: -40, y: -10, w: 80, h: 40 } };
const measure = (e) => boxes[e.item] ?? null;
const gone = (item, x, y, m0) => [{ i: 0, d: 4, elements: [inst(item, x, y, m0)] }, { i: 4, d: 4, elements: [] }, { i: 8, d: 2, elements: [inst(item, x, y, m0)] }];
const only = (item, x, y, m0) => [{ i: 0, d: 4, elements: [] }, { i: 4, d: 4, elements: [inst(item, x, y, m0)] }, { i: 8, d: 2, elements: [] }];
const plain = { name: "Talk", length: 10, layers: [
  layer("Symbol_5", held(inst("Symbol 5", 200, 0))), // 0 head
  layer("Symbol_42", only("Symbol 42 copy", 260, 180, -1)), layer("Symbol_41", only("Symbol 41", 290, 110, -1)), // 1, 2 in front
  layer("Symbol_1", held(inst("Symbol 1", 200, 0))), // 3 body
  layer("Symbol_42", gone("Symbol 42 copy", 290, 210, -1)), layer("Symbol_41", gone("Symbol 41", 290, 110, -1)), layer("Symbol_40", held(inst("Symbol 40 copy 2", 290, 20, -1))), // 4-6
  layer("Symbol_42", held(inst("Symbol 42 copy", 110, 210))), layer("Symbol_41", held(inst("Symbol 41", 110, 110))), layer("Symbol_40", held(inst("Symbol 40 copy 2", 110, 20))), // 7-9
  layer("Symbol_15", held(inst("Symbol 15", 240, 780))), layer("Symbol_14", held(inst("Symbol 14", 240, 590))), layer("Symbol_13", held(inst("Symbol 13", 240, 390))), // 10-12 a leg
] };
const of = timelines({ Talk: plain });
for (const frame of [0, 5, 9]) {
  arms = a.findArms(of, "Talk", {}, measure, { frame });
  assert.deepEqual(at(arms, "Left", plain, 0), [["Shoulder", 6], ["Wrist", 5], ["Hand", 4]], `asked on frame ${frame}`);
  assert.deepEqual(at(arms, "Left", plain, 5), [["Shoulder", 6], ["Wrist", 2], ["Hand", 1]]);
  assert.deepEqual(at(arms, "Left", plain, 9), [["Shoulder", 6], ["Wrist", 5], ["Hand", 4]]);
  assert.deepEqual(at(arms, "Right", plain, 5), [["Shoulder", 9], ["Wrist", 8], ["Hand", 7]]);
  assert.deepEqual([arms.torso, arms.head], [3, 0]);
}
assert.deepEqual(a.layersOf(arms.Left).sort(), [1, 2, 4, 5, 6]);
// A leg picked is no arm.
const leg = a.findArms(of, "Talk", {}, measure, { picks: [{ layer: 10, el: 0 }, { layer: 11, el: 0 }, { layer: 12, el: 0 }] });
assert.deepEqual(at(leg, "Left", plain, 0), [["Shoulder", 6], ["Wrist", 5], ["Hand", 4]]);

// ---- the movement: a strip for each part and level, so the front stretch stays in front
const strips = a.movementOf(plain, arms.Left, arms);
assert.deepEqual(strips.map((s) => `${s.role}${s.level}`).sort(), ["Hand1", "Hand2", "Shoulder2", "Wrist1", "Wrist2"]);

// Put on the same pose from frame 5 (its own front layers show then): 15 frames long, what was before stays, no old hand left behind.
let out = a.swapArmMovement(plain, arms, "Left", strips, { frame: 5, T: [1, 0, 0, 1, 1000, 0], sourceLength: 10 });
assert.equal(out.timeline.length, 15);
assert.equal(out.timeline.layers.length, plain.layers.length, "the arm's own layers are used again");
assert.equal(spans(out.timeline.layers[1]), "0+4 4+1:Symbol 42 copy@260 5+4 9+4:Symbol 42 copy@1260 13+2");
assert.equal(spans(out.timeline.layers[4]), "0+4:Symbol 42 copy@290 4+1 5+4:Symbol 42 copy@1290 9+4 13+2:Symbol 42 copy@1290");
assert.equal(spans(out.timeline.layers[6]), "0+5:Symbol 40 copy 2@290 5+10:Symbol 40 copy 2@1290");
assert.equal(spans(out.timeline.layers[7]), "0+15:Symbol 42 copy@110", "the other arm is held to the new end");
assert.deepEqual(out.picks, [{ layer: 6, el: 0 }, { layer: 5, el: 0 }, { layer: 4, el: 0 }]);
out.timeline.layers.forEach(drawn);
assert.equal(plain.layers[4].frames[0].d, 4, "the input is not changed");

// ---- a pose with no front layers: they are made just above the body, and not counted with the file's layers of that name
const simple = { ...plain, layers: plain.layers.filter((_, i) => i !== 1 && i !== 2).map((l, i) => (i === 2 || i === 3 ? layer(l.name, held(l.frames[0].elements[0])) : l)) };
const theirs = a.findArms(timelines({ Talk: simple }), "Talk", {}, measure, {});
out = a.swapArmMovement(simple, theirs, "Left", strips, { frame: 0, T: [1, 0, 0, 1, 0, 0], sourceLength: 10 });
assert.deepEqual(out.timeline.layers.map((l) => l.name).slice(0, 5), ["Symbol_5", "Symbol_42", "Symbol_41", "Symbol_1", "Symbol_42"]);
assert.equal(out.timeline.layers[1].fileName, "");
assert.equal(spans(out.timeline.layers[1]), "0+4 4+4:Symbol 42 copy@260 8+2");
// Swapped again: the same layers, no new ones.
const once = a.findArms(timelines({ Talk: out.timeline }), "Talk", {}, measure, {});
assert.equal(a.swapArmMovement(out.timeline, once, "Left", strips, { frame: 0, T: [1, 0, 0, 1, 0, 0], sourceLength: 10 }).timeline.layers.length, out.timeline.layers.length);
// The other way: a movement without a front stretch leaves nothing on the front layers.
out = a.swapArmMovement(plain, arms, "Left", a.movementOf(simple, theirs.Left, theirs), { frame: 0, T: [1, 0, 0, 1, 0, 0], sourceLength: 10 });
assert.ok([1, 2].every((i) => out.timeline.layers[i].frames.every((k) => !k.elements.length)));

// ---- a tween running past the frame: what showed before the frame stays
const moving = { ...simple, layers: simple.layers.map((l, i) => (i === 2 ? layer(l.name, [{ i: 0, d: 8, tween: "motion", elements: [inst("Symbol 42 copy", 290, 210, -1)] }, { i: 8, d: 2, elements: [inst("Symbol 42 copy", 370, 210, -1)] }]) : l)) };
const movingArms = a.findArms(timelines({ Talk: moving }), "Talk", {}, measure, {});
out = a.swapArmMovement(moving, movingArms, "Left", a.movementOf(simple, theirs.Left, theirs), { frame: 4, T: [1, 0, 0, 1, 0, 0], sourceLength: 6 });
assert.equal(spans(out.timeline.layers[2]), "0+3t:Symbol 42 copy@290 3+1:Symbol 42 copy@320 4+6:Symbol 42 copy@290");

// ---- the same with an eased tween: cut short it would run differently, so its frames are kept one by one
const eased = { ...moving, layers: moving.layers.map((l, i) => (i === 2 ? { ...l, frames: l.frames.map((k) => (k.i ? k : { ...k, ease: { intensity: 100 } })) } : l)) };
const { resolveElements } = require("./native/ops.js");
out = a.swapArmMovement(eased, a.findArms(timelines({ Talk: eased }), "Talk", {}, measure, {}), "Left", a.movementOf(simple, theirs.Left, theirs), { frame: 4, T: [1, 0, 0, 1, 0, 0], sourceLength: 6 });
for (const f of [0, 1, 2, 3]) assert.ok(Math.abs(resolveElements(out.timeline.layers[2], f)[0].m[4] - resolveElements(eased.layers[2], f)[0].m[4]) < 1e-9, `eased frame ${f}`);

// ---- a hand drawn as a shape that changes (a shape tween): its in-between points are placed with it
const seg = { a: [0, 0], b: [10, 0], curves: [[1, 0, 0, 5, 5, 0, 0, 15, 5]], f1: 1, f2: 1, s1: 0, s2: 0 };
const shape = { k: "shape", m: [1, 0, 0, 1, 0, 0], fills: [], strokes: [], fillStyles: { 1: "#f00" }, strokeStyles: {} };
out = a.swapArmMovement(simple, theirs, "Left", [{ role: "Hand", level: 2, order: 9, keys: [{ i: 0, d: 5, tween: "shape", morph: [seg], elements: [shape] }, { i: 5, d: 5, elements: [shape] }] }], { frame: 0, T: [2, 0, 0, 2, 100, 50], sourceLength: 10 });
const placedKey = out.timeline.layers.flatMap((l) => l.frames).find((k) => k.morph);
assert.deepEqual([placedKey.morph[0].a, placedKey.morph[0].b], [[100, 50], [120, 50]]);
assert.deepEqual(placedKey.morph[0].curves[0], [1, 100, 50, 110, 60, 100, 50, 130, 60]);

// ---- Without Animation: joints stay on the old joints, the drawing turned to point the same way
const part = (x, y) => ({ x, y, element: inst("n", x, y) });
const [upper, lower, hand] = a.refit([part(0, 0), part(0, 100), part(0, 200)], [part(5, 5), part(105, 5), part(205, 5)], 1);
const near = (m, want) => want.forEach((v, i) => assert.ok(Math.abs(m[i] - v) < 1e-9, `${m} vs ${want}`));
near(upper, [0, 1, -1, 0, 0, 0]); near(lower, [0, 1, -1, 0, 0, 100]); near(hand, [0, 1, -1, 0, 0, 200]);
// Over the whole pose: every layer the arm is on gets its own placement, each joint staying where it was on that layer.
const nowParts = a.armPartsAt(arms.Left, plain, 0), all = a.refitAll(plain, arms.Left, nowParts, a.armPartsAt(theirs.Left, simple, 0), 1, 0);
assert.deepEqual(all.map((r) => r.layer).sort(), [1, 2, 4, 5, 6]);
for (const r of all) { const old = a.armPartsAt(arms.Left, plain, r.frame).find((p) => p.layer === r.layer); assert.ok(Math.hypot(r.placed[4] - old.x, r.placed[5] - old.y) < 1e-9); }
// ---- a swap marks what every part is: the next swap reads it, whatever the body looks like by now, before and after the frame swapped at
{
  const before = a.findArms(of, "Talk", {}, measure, { frame: 5 });
  const strips = a.movementOf(plain, before.Right, before);
  const { timeline } = a.swapArmMovement(plain, before, "Left", strips, { frame: 5, T: [1, 0, 0, 1, 0, 0], sourceLength: 10 });
  // (Nothing can be measured any more: only the marks tell.)
  const again = a.findArms(timelines({ Talk: timeline }), "Talk", {}, () => null, { frame: 7 });
  assert.ok(again.Left && again.Right, "both arms known after a swap");
  for (const frame of [0, 4, 5, 9, 14]) assert.equal(a.armPartsAt(again.Left, timeline, frame).length, 3, `the left arm is whole on frame ${frame}`);
  assert.deepEqual(a.armPartsAt(again.Left, timeline, 7).map((p) => p.item), a.armPartsAt(before.Right, plain, 2).map((p) => p.item));
  assert.deepEqual(a.armPartsAt(again.Right, timeline, 7).map((p) => p.item), a.armPartsAt(before.Right, plain, 7).map((p) => p.item));
  assert.equal(timeline.layers[again.torso].name, "Symbol_1"); assert.equal(timeline.layers[again.head].name, "Symbol_5");
  // The other arm swapped next leaves the first one alone.
  const second = a.swapArmMovement(timeline, again, "Right", a.movementOf(plain, before.Left, before), { frame: 7, T: [1, 0, 0, 1, 0, 0], sourceLength: 10 }).timeline;
  const both = a.findArms(timelines({ Talk: second }), "Talk", {}, () => null, { frame: 7 });
  assert.deepEqual(a.armPartsAt(both.Left, second, 7).map((p) => [p.item, p.x, p.y]), a.armPartsAt(again.Left, timeline, 7).map((p) => [p.item, p.x, p.y]));
  // Marked once: marking again changes nothing (the very same layers).
  const marked = a.markArms(plain, before);
  a.markArms(marked, before).layers.forEach((layer, i) => assert.equal(layer, marked.layers[i]));
  assert.ok(plain.layers.every((layer) => layer.frames.every((k) => k.elements.every((el) => !("armPart" in el)))), "the pose given is not touched");
}
// ---- another character's arm: how far its drawing goes past the shoulder joint, in the pose's units
{
  const arm = (scale) => [{ role: "Shoulder", element: { ...inst("Upper", 100, 50), m: [scale, 0, 0, scale, 100, 50] }, x: 100, y: 50 }, { role: "Wrist", element: inst("Lower", 100, 150), x: 100, y: 150 }];
  assert.equal(a.shoulderTop(arm(1), () => ({ x: -20, y: -30, w: 40, h: 140 })), 30);
  assert.equal(a.shoulderTop(arm(2), () => ({ x: -20, y: -30, w: 40, h: 140 })), 60);
  assert.equal(a.shoulderTop([], () => null), 0);
}

// ---- only the parts picked are swapped: what is not picked stays, and the joints stay closed on every frame
{
  assert.equal(a.wantName({ Left: ["Wrist", "Hand"] }), "Left Forearm + Hand");
  assert.equal(a.wantName({ Left: ["Hand", "Shoulder", "Wrist"] }), "Left Arm");
  assert.equal(a.wantName({ Left: ["Hand"], Right: ["Hand"] }), "Both Hands");
  assert.equal(a.wantName({ Left: ["Hand", "Shoulder", "Wrist"], Right: ["Hand"] }), "Left Arm, Right Hand");
  assert.equal(a.wantCount({ Left: ["Wrist", "Hand"], Right: ["Hand"] }), 3);
  // Another pose: its own drawings, the forearm swinging (a tween), the hand held to its end.
  const turned = (item, x, y, deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), n = Math.sin(r); return { ...inst(item, x, y), m: [c, n, -n, c, x, y] }; };
  const wave = { name: "Wave", length: 10, layers: [
    layer("Hand", [{ i: 0, d: 9, tween: "motion", elements: [turned("New hand", 500, 300, 0)] }, { i: 9, d: 1, elements: [turned("New hand", 400, 200, 90)] }]),
    layer("Forearm", [{ i: 0, d: 9, tween: "motion", elements: [turned("New forearm", 500, 200, 0)] }, { i: 9, d: 1, elements: [turned("New forearm", 500, 200, 90)] }]),
    layer("Upper", held(turned("New upper", 500, 100, 0))), layer("Body", held(inst("Symbol 1", 400, 0))),
  ] };
  const run = (layerAt) => [{ layer: layerAt, el: 0, from: 0, to: 10 }];
  const waveArms = { Left: { side: "Left", tracks: [{ role: "Shoulder", runs: run(2) }, { role: "Wrist", runs: run(1) }, { role: "Hand", runs: run(0) }] }, Right: null, torso: 3, head: null, length: 10 };
  const swap = (picked, frame) => a.swapArmParts(simple, theirs, "Left", picked, a.movementOf(wave, waveArms.Left, waveArms), { timeline: wave, arms: waveArms, length: 10 }, { frame, T: [1, 0, 0, 1, -210, -80] });
  const find = (timeline, frame, item) => { const all = timeline.layers.flatMap((l) => resolveElements(l, frame)).filter((e) => e.item === item && (item.startsWith("New") || e.m[4] !== 110)); assert.ok(all.length <= 1, `one ${item} on frame ${frame}`); return all[0]; };
  const close = (e, x, y, what) => assert.ok(e && Math.hypot(e.m[4] - x, e.m[5] - y) < 2, `${what}: ${e && e.m} is not at ${x},${y}`);
  // Forearm + hand: the pose's own upper arm stays, the new forearm hangs on its elbow, the new hand on the new forearm.
  let t = swap(["Wrist", "Hand"], 3);
  t.layers.forEach(drawn);
  assert.equal(t.length, 13);
  for (let f = 0; f < 13; f += 1) {
    close(find(t, f, "Symbol 40 copy 2"), 290, 20, `own upper arm, frame ${f}`);
    assert.equal(!!find(t, f, "New forearm"), f >= 3); assert.equal(!!find(t, f, "New hand"), f >= 3); assert.equal(!!find(t, f, "Symbol 41"), f < 3); assert.equal(!!find(t, f, "Symbol 42 copy"), f < 3);
    assert.ok(!find(t, f, "New upper"), "the upper arm was not picked");
    if (f >= 3) close(find(t, f, "New forearm"), 290, 110, `new forearm on the elbow, frame ${f}`);
  }
  // Only the hand: it hangs on the pose's own wrist.
  t = swap(["Hand"], 0);
  for (let f = 0; f < 10; f += 1) { close(find(t, f, "New hand"), 290, 210, `new hand on the wrist, frame ${f}`); close(find(t, f, "Symbol 41"), 290, 110, `own forearm, frame ${f}`); assert.ok(!find(t, f, "New forearm")); }
  // Upper arm + forearm: the pose's own hand goes along with the new forearm.
  t = swap(["Shoulder", "Wrist"], 0);
  const start = find(t, 0, "Symbol 42 copy"), end = find(t, 9, "Symbol 42 copy");
  assert.ok(start && end && !find(t, 0, "New hand"), "the own hand stays"); assert.ok(Math.hypot(start.m[4] - end.m[4], start.m[5] - end.m[5]) > 50, "and moves with the new forearm");
  // All three: just the same as the whole arm.
  assert.equal(JSON.stringify(swap(["Shoulder", "Wrist", "Hand"], 3)), JSON.stringify(a.swapArmMovement(simple, theirs, "Left", a.movementOf(wave, waveArms.Left, waveArms), { frame: 3, T: [1, 0, 0, 1, -210, -80], sourceLength: 10 }).timeline));
  // The other arm is left alone.
  for (const f of [0, 9]) assert.deepEqual(t.layers.flatMap((l) => resolveElements(l, f)).filter((e) => e.m[4] === 110).map((e) => e.item), ["Symbol 42 copy", "Symbol 41", "Symbol 40 copy 2"]);
}

console.log("arm swap ok");
