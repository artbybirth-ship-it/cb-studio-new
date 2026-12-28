const assert = require("assert");
const o = require("./native/ops.js");
const I = [1,0,0,1,0,0];
const inst = (tx) => ({ k: "instance", item: "A", symbolType: "graphic", m: [1,0,0,1,tx,0], pivot: [0,0], loop: "loop", first: 0 });
const L = (frames) => ({ name: "l", type: "normal", parent: null, hidden: false, frames });
const spans = (l) => l.frames.map((k) => `${k.i}+${k.d}${k.tween ? "t" : ""}`).join(" ");
let l = L([{ i: 0, d: 10, elements: [inst(0)] }]);
// F6 in the middle of a hold
let a = o.insertKeyframe(l, 4); assert.equal(spans(a), "0+4 4+6"); assert.notStrictEqual(a, l); assert.equal(spans(l), "0+10");
assert.equal(o.insertKeyframe(a, 4), a, "F6 on a key is a no-op");
// F6 on a tween captures the tweened position
let t = L([{ i: 0, d: 10, elements: [inst(0)], tween: "motion" }, { i: 10, d: 1, elements: [inst(100)] }]);
let tf = o.insertKeyframe(t, 5); assert.equal(spans(tf), "0+5t 5+5t 10+1");
assert.ok(Math.abs(tf.frames[1].elements[0].m[4] - 50) < 1e-6, "tweened x");
// F6 past the end repeats the last key
let pe = o.insertKeyframe(l, 14); assert.equal(spans(pe), "0+14 14+1"); assert.equal(pe.frames[1].elements.length, 1);
// F5 then remove frames
let f5 = o.insertFrames(a, 2, 3); assert.equal(spans(f5), "0+7 7+6");
let rm = o.removeFrames(f5, 2, 4); assert.equal(spans(rm), "0+4 4+6");
let rm2 = o.removeFrames(a, 3, 5); assert.equal(spans(rm2), "0+3 3+4", spans(rm2));
let rm3 = o.removeFrames(l, 6, 9); assert.equal(spans(rm3), "0+6");
// remove a whole key
let rm4 = o.removeFrames(a, 4, 9); assert.equal(spans(rm4), "0+4");
// Remove frames deleting a tween's end key stops the tween
let rt = o.removeFrames(t, 10, 10); assert.equal(spans(rt), "0+10");
// Clear keyframe merges into previous
assert.equal(spans(o.clearKeyframe(a, 4)), "0+10");
// Move keyframe
// (as Animate: the frames left join the span before; the key shows until the next keyframe; keys after it stay)
assert.equal(spans(o.moveKeyframe(a, 4, 7)), "0+7 7+3", "later, inside its own span");
// F5 on empty frames past the layer's end draws the layer on up to the last of them (Animate)
assert.equal(spans(o.insertFrames(l, 15, 6)), "0+21", "F5 past the end");
assert.equal(spans(o.insertFrames(a, 10, 1)), "0+4 4+7", "F5 on the first frame after the end");
assert.equal(spans(o.insertFrames(a, 2, 3)), "0+7 7+6", "F5 inside still inserts");
// The first keyframe dragged later: frame 1 becomes a blank keyframe
{ const m = o.moveKeyframe(a, 0, 2); assert.equal(spans(m), "0+2 2+2 4+6", spans(m)); assert.equal(m.frames[0].elements.length, 0); assert.equal(m.frames[1].elements.length, 1); }
{ const m = o.moveFrames(a, 0, 0, 3); assert.equal(spans(m), "0+3 3+1 4+6", spans(m)); assert.equal(m.frames[0].elements.length, 0); }
{ const m = o.moveFrames(a, 0, 4, 2); assert.equal(spans(m), "0+2 2+4 6+4", spans(m)); assert.equal(m.frames[0].elements.length, 0); }
{ const back = o.moveKeyframe(o.moveKeyframe(a, 0, 2), 2, 0); assert.equal(spans(back), "0+4 4+6", "and back onto frame 1"); assert.equal(back.frames[0].elements.length, 1); }
assert.equal(o.moveFrames(a, 0, 0, -1), a, "the first keyframe can't move earlier");
{ const blank = o.moveKeyframe(a, 0, 2); assert.equal(spans(o.moveFrames(blank, 0, 0, 2)), spans(blank), "a blank first keyframe stays"); }

assert.equal(spans(o.moveKeyframe(a, 4, 2)), "0+2 2+8", "earlier: it shows up to the next keyframe (the layer's end)");
{
  const three = L([{ i: 0, d: 4, elements: [inst(0)] }, { i: 4, d: 4, elements: [inst(1)] }, { i: 8, d: 4, elements: [inst(2)] }]);
  assert.equal(spans(o.moveKeyframe(three, 4, 5)), "0+5 5+3 8+4", "one frame later: the next key stays");
  assert.equal(spans(o.moveKeyframe(three, 4, 9)), "0+8 8+1 9+3", "over the next key: cuts its span");
  assert.equal(spans(o.moveKeyframe(three, 4, 8)), "0+8 8+4", "onto the next key: replaces it");
  assert.equal(o.moveKeyframe(three, 4, 8).frames[1].elements[0].m[4], 1, "...with the moved key's content");
  assert.equal(spans(o.moveKeyframe(three, 0, 2)), "0+2 2+2 4+4 8+4", "the first key moved later leaves a blank keyframe on frame 1 (Animate)");
  assert.equal(spans(o.moveKeyframe(three, 8, 15)), "0+4 4+8 15+4", "past the end: keeps its length, the span before carries on");
  const tw = L([{ i: 0, d: 4, elements: [inst(0)], tween: "motion" }, { i: 4, d: 4, elements: [inst(10)] }, { i: 8, d: 2, elements: [inst(20)] }]);
  assert.equal(spans(o.moveKeyframe(tw, 4, 6)), "0+6t 6+2 8+2", "the tween before now runs to where the key went");
}
// setMatrix on a tween frame makes a key
let sm = o.setMatrix(t, 5, 0, [1,0,0,1,77,0]); assert.equal(spans(sm), "0+5t 5+5t 10+1"); assert.equal(sm.frames[1].elements[0].m[4], 77);
// editing mid-span on a held layer changes the span's own key (no split), as in Animate
let held = o.setMatrix(l, 5, 0, [1,0,0,1,9,0]); assert.equal(spans(held), "0+10"); assert.equal(held.frames[0].elements[0].m[4], 9);
// blank keyframe
let bk = o.insertBlankKeyframe(l, 3); assert.equal(bk.frames[1].elements.length, 0);
// history
let h = o.history(l); h = o.commit(h, a); h = o.commit(h, f5); h = o.undo(h); assert.equal(h.present, a); h = o.redo(h); assert.equal(h.present, f5);
// ---- shape tweens
const sq = (x, y, w, c) => ({ k: "shape", m: [1,0,0,1,0,0], fillStyles: { 1: { t: "solid", color: c, alpha: 1 } }, strokeStyles: {}, strokes: [],
  fills: [{ style: { t: "solid", color: c, alpha: 1 }, paths: [[["M", x, y], ["L", x + w, y], ["L", x + w, y + w], ["L", x, y + w], ["L", x, y]]] }] });
const box = (els) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const e of els) for (const f of e.fills) for (const p of f.paths) for (const c of p) { const [px, py] = c.slice(-2); x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); } return [x0, y0, x1, y1]; };
let st = L([{ i: 0, d: 10, elements: [sq(0, 0, 100, "#FF0000")] }, { i: 10, d: 1, elements: [sq(200, 0, 50, "#0000FF")] }]);
st = o.setTween(st, 0, "shape");
assert.ok(st.frames[0].morph && st.frames[0].morph.length === 1, "morph computed on setTween");
const seg = st.frames[0].morph[0];
assert.equal(seg.curves.length, 4); assert.deepEqual([seg.f1, seg.f2], [0, 0]);
// the morph's two ends are the two squares' outlines
const ends = (seg) => [seg.curves.map((c) => [c[3], c[4]]), seg.curves.map((c) => [c[7], c[8]])];
const [ea, eb] = ends(seg);
assert.ok(Math.min(...ea.map((p) => p[0])) === 0 && Math.max(...ea.map((p) => p[0])) === 100);
assert.ok(Math.min(...eb.map((p) => p[0])) === 200 && Math.max(...eb.map((p) => p[0])) === 250);
// F6 in the middle of the tween captures the tweened artwork, and both halves still tween
let sf = o.insertKeyframe(st, 5); assert.equal(spans(sf), "0+5 5+5 10+1".replace("0+5", "0+5t").replace("5+5", "5+5t"));
const mid = box(sf.frames[1].elements); assert.ok(mid[0] > 0 && mid[0] < 200 && mid[2] > 100 && mid[2] < 250, "mid box " + mid);
assert.ok(sf.frames[0].morph && sf.frames[1].morph, "both halves re-matched");
// editing the end key re-matches the tween into it
let se = o.setMatrix(st, 10, 0, [2, 0, 0, 2, 0, 0]); assert.ok(se.frames[0].morph, "re-matched after edit");
assert.notDeepEqual(se.frames[0].morph, st.frames[0].morph);
// unequal outlines: 4 corners vs a 6-sided shape are cut at each other's corners (as Animate does: between the longer count and a + b − 1)
const hex = { k: "shape", m: [1,0,0,1,0,0], fillStyles: { 1: { t: "solid", color: "#00FF00", alpha: 1 } }, strokeStyles: {}, strokes: [], fills: [{ style: { t: "solid", color: "#00FF00", alpha: 1 }, paths: [[["M", 0, 0], ["L", 10, 0], ["L", 15, 8], ["L", 10, 16], ["L", 0, 16], ["L", -5, 8], ["L", 0, 0]]] }] };
let hx = o.setTween(L([{ i: 0, d: 4, elements: [sq(0, 0, 20, "#00FF00")] }, { i: 4, d: 1, elements: [hex] }]), 0, "shape");
assert.ok(hx.frames[0].morph[0].curves.length >= 6 && hx.frames[0].morph[0].curves.length <= 9, "cut at each other's corners: " + hx.frames[0].morph[0].curves.length);
// an outline with no partner shrinks to its centre
let two = o.setTween(L([{ i: 0, d: 4, elements: [sq(0, 0, 20, "#00FF00"), sq(100, 0, 20, "#00FF00")] }, { i: 4, d: 1, elements: [sq(0, 0, 20, "#00FF00")] }]), 0, "shape");
assert.equal(two.frames[0].morph.length, 2);
console.log("ops: all assertions passed");

// Phase 4a: the eye and Delete layer
{
  const mk = (name, parent) => ({ name, type: "normal", parent, hidden: false, frames: [{ i: 0, d: 5, elements: [inst(0)] }] });
  const base = mk("a", null);
  const off = o.setLayerOff(base, true);
  assert.equal(off.off, true); assert.notStrictEqual(off, base); assert.ok(!base.off, "input not changed");
  assert.equal(o.setLayerOff(base, false), base, "already visible is a no-op");
  assert.equal(o.setLayerOff(off, true), off, "already off is a no-op");
  assert.equal(o.setLayerOff(off, false).off, false);
  // delete: parents are renumbered, and a deleted folder's children move up
  const ls = [mk("top", null), mk("folder", null), mk("in-folder", 1), mk("after", null), mk("in-folder2", 1)];
  const d1 = o.deleteLayers(ls, [0]);
  assert.deepEqual(d1.map((l) => l.name + ":" + l.parent), ["folder:null", "in-folder:0", "after:null", "in-folder2:0"], "renumbered");
  const d2 = o.deleteLayers(ls, [1]);
  assert.deepEqual(d2.map((l) => l.name + ":" + l.parent), ["top:null", "in-folder:null", "after:null", "in-folder2:null"], "children of a deleted folder move up");
  const d3 = o.deleteLayers(ls, [2, 4]);
  assert.deepEqual(d3.map((l) => l.name), ["top", "folder", "after"]);
  assert.equal(o.deleteLayers(ls, []), ls, "nothing to delete returns the same list");
  assert.equal(o.deleteLayers(ls, [99]), ls, "out of range ignored");
  assert.equal(ls.length, 5, "input not changed");
  const nested = [mk("f1", null), mk("f2", 0), mk("leaf", 1)];
  assert.deepEqual(o.deleteLayers(nested, [1]).map((l) => l.name + ":" + l.parent), ["f1:null", "leaf:0"], "grandchild lands in the grandparent");
  console.log("layer eye and delete ok");
}

// Phase 4b: swap symbol
{
  const ins = (item, m) => ({ k: "instance", item, symbolType: "graphic", m, pivot: [1, 2], loop: "loop", first: 0, name: "n" });
  const layer = { name: "mouth", type: "normal", parent: null, hidden: false, frames: [
    { i: 0, d: 3, elements: [ins("Mouth_A", [1, 0, 0, 1, 10, 20]), ins("Other", [1, 0, 0, 1, 0, 0])], tween: "motion" },
    { i: 3, d: 3, elements: [ins("Mouth_A", [0, 1, -1, 0, 30, 40])] },
    { i: 6, d: 2, elements: [ins("Different", [1, 0, 0, 1, 5, 5])] },
  ] };
  const to = { k: "instance", item: "Pasted from X/Mouth_B", symbolType: "movie clip", m: [9, 9, 9, 9, 9, 9], pivot: [7, 8], loop: "loop", first: 0 };
  const out = o.swapSymbol(layer, "Mouth_A", to, 2);
  assert.deepEqual(out.frames[0].elements.map((e) => e.item), ["Pasted from X/Mouth_B", "Other"], "only the matching instance changes");
  assert.deepEqual(out.frames[0].elements[0].m, [2, 0, 0, 2, 10, 20], "position kept, size scaled");
  assert.deepEqual(out.frames[1].elements[0].m, [0, 2, -2, 0, 30, 40], "rotation kept, every keyframe swapped");
  assert.equal(out.frames[0].elements[0].symbolType, "movie clip");
  assert.deepEqual(out.frames[0].elements[0].pivot, [7, 8]);
  assert.equal(out.frames[0].elements[0].name, "n", "instance name kept");
  assert.equal(out.frames[0].tween, "motion", "tween kept");
  assert.equal(out.frames[2].elements[0].item, "Different", "other symbols untouched");
  assert.equal(layer.frames[0].elements[0].item, "Mouth_A", "input not changed");
  assert.equal(o.swapSymbol(layer, "Nothing", to), layer, "no match returns the same layer");
  console.log("swap symbol ok");
}

// insert layer: above the picked layer, in its folder; parents below shift
{
  const named = (name, type = "normal", parent = null) => ({ name, type, parent, hidden: false, frames: [] });
  // 0 top, 1 folder, 2 in folder, 3 mask, 4 masked by 3
  const layers = [named("top"), named("F", "folder"), named("inF", "normal", 1), named("M", "mask"), named("under", "normal", 3)];
  const fresh = named("new");
  const a = o.insertLayer(layers, 2, fresh);
  assert.deepEqual(a.map((l) => l.name), ["top", "F", "new", "inF", "M", "under"], "above the picked layer");
  assert.equal(a[2].parent, 1, "in the picked layer's folder");
  assert.equal(a[3].parent, 1, "folder above keeps its index");
  assert.equal(a[5].parent, 4, "masked layer follows its mask down");
  const b = o.insertLayer(layers, 3, fresh);
  assert.equal(b[3].parent, null, "a mask is not a folder: the new layer is not masked");
  assert.equal(b[5].parent, 4, "masked layer still points at its mask");
  assert.equal(o.insertLayer(layers, 0, fresh)[0].name, "new", "on top");
  assert.equal(o.insertLayer(layers, 99, fresh)[5].name, "new", "past the end: at the bottom");
  assert.equal(layers[4].parent, 3, "input not changed");
  console.log("insert layer ok");
}

// rename, lock, duplicate layers
{
  const named = (name, type = "normal", parent = null) => ({ name, type, parent, hidden: false, frames: [{ i: 0, d: 2, elements: [inst(5)] }] });
  const layers = [named("top"), named("M", "mask"), named("under", "normal", 1), named("F", "folder"), named("inF", "normal", 3)];
  const r = o.renameLayer(layers, 2, " Arm ");
  assert.equal(r[2].name, "Arm"); assert.equal(r[2].fileName, "under", "keeps its file name");
  assert.equal(o.renameLayer(r, 2, "Leg")[2].fileName, "under", "a second rename keeps the first file name");
  assert.equal(o.renameLayer(layers, 2, "  "), layers, "an empty name changes nothing");
  assert.equal(o.setLayerLocked(layers[0], true).locked, true);
  assert.equal(o.setLayerLocked(layers[0], false), layers[0], "unchanged: the same layer");
  const d = o.duplicateLayers(layers, [2, 4, 1, 3]);
  assert.deepEqual(d.layers.map((l) => l.name), ["top", "M", "under copy", "under", "F", "inF copy", "inF"], "copies above the originals; mask and folder not copied");
  assert.deepEqual(d.copies, [2, 5]);
  assert.equal(d.layers[2].parent, 1, "a copy under a mask stays under it");
  assert.equal(d.layers[5].parent, 4, "a copy in a folder stays in it (the folder moved down one)");
  assert.equal(d.layers[6].parent, 4);
  assert.equal(d.layers[2].fileName, "", "a copy is not a layer of the file");
  assert.notEqual(d.layers[2].frames, layers[2].frames, "the copy has its own keyframes");
  d.layers[2].frames[0].elements[0].m[4] = 99;
  assert.equal(layers[2].frames[0].elements[0].m[4], 5, "changing the copy leaves the original");
  console.log("rename / lock / duplicate layers ok");
}

// copy / cut / paste frames
{
  // a: hold 0-3 (x 0), tween 4-7 (x 40 -> 80), hold 8-9 (x 80)
  const layer = L([{ i: 0, d: 4, elements: [inst(0)] }, { i: 4, d: 4, elements: [inst(40)], tween: "motion" }, { i: 8, d: 2, elements: [inst(80)] }]);
  const x = (l, f) => o.resolveElements(l, f)[0]?.m[4];
  // copying the whole tween with its end key keeps the tween
  const whole = o.copyFrames(layer, 4, 8);
  assert.equal(whole.length, 5);
  assert.deepEqual(whole.frames.map((k) => [k.i, k.d, !!k.tween]), [[0, 4, true], [4, 1, false]]);
  // copying from the middle of the tween: starts with what shows there and ends as frame 7 looked (a tween between the two)
  const mid = o.copyFrames(layer, 5, 7);
  assert.deepEqual(mid.frames.map((k) => [k.i, k.d, !!k.tween]), [[0, 2, true], [2, 1, false]]);
  assert.equal(mid.frames[0].elements[0].m[4], 50, "the tweened state at the start");
  assert.equal(mid.frames[1].elements[0].m[4], 70, "the tweened state at the end");
  const midPasted = o.pasteFrames(L([{ i: 0, d: 20, elements: [inst(0)] }]), 10, mid);
  for (let k = 0; k < 3; k += 1) assert.equal(x(midPasted, 10 + k), x(layer, 5 + k), "a linear tween pastes exactly, frame " + k);
  // pasting the tween over frames 0-4: frames 0-4 replaced, 5 on shows as before
  const pasted = o.pasteFrames(layer, 0, whole);
  for (const f of [0, 2, 4]) assert.equal(x(pasted, f), x(layer, f + 4), "pasted frame " + f);
  for (const f of [5, 6, 7, 8, 9]) assert.equal(x(pasted, f), x(layer, f), "after the paste, frame " + f + " shows as before");
  // pasting a hold into the middle of the tween: the tween before now runs into the pasted key
  const held = o.pasteFrames(layer, 6, { length: 1, frames: [{ i: 0, d: 1, elements: [inst(500)] }] });
  assert.equal(x(held, 6), 500); assert.equal(x(held, 5), 40 + (500 - 40) / 2, "tween 4 -> 6 now ends at the pasted key");
  assert.equal(x(held, 7), x(layer, 7), "frame 7 shows as before");
  // pasting past the layer's end leaves a gap, then the frames
  const far = o.pasteFrames(layer, 12, mid);
  assert.equal(o.resolveElements(far, 11).length, 0, "gap");
  assert.equal(x(far, 12), 50);
  // cut: the frames empty, what follows unchanged
  const cut = o.cutFrames(layer, 1, 5);
  assert.equal(cut.clip.length, 5);
  assert.equal(o.resolveElements(cut.layer, 3).length, 0, "cut frames are empty");
  assert.equal(x(cut.layer, 0), 0); assert.equal(x(cut.layer, 6), x(layer, 6), "after the cut as before");
  assert.equal(layer.frames.length, 3, "input not changed");
  console.log("copy / paste frames ok");
}

// F6 in the middle of a span: nested symbols carry on from the frame they had reached
{
  const g = (loop) => ({ k: "instance", item: "G", symbolType: "graphic", m: [1,0,0,1,0,0], pivot: [0,0], loop, first: 2 });
  const mc = { k: "instance", item: "M", symbolType: "movie clip", m: [1,0,0,1,0,0], pivot: [0,0], loop: "loop", first: 0 };
  const layer = L([{ i: 0, d: 10, elements: [g("loop"), g("play once reverse"), g("single frame"), mc] }]);
  const split = o.insertKeyframe(layer, 4).frames[1].elements;
  assert.deepEqual(split.map((e) => e.first), [6, -2, 2, 0], "graphics: loop +4, reverse -4, single frame stays; a movie clip's first is left");
  assert.equal(split[3].carried, 4, "a movie clip carries on through its own field");
  // a movie clip's firstFrame from the file is ignored, as the player does
  assert.equal(require("./native/evaluate.js").innerFrame({ ...mc, first: 5 }, 2, 7), 2);
  const ev = require("./native/evaluate.js");
  for (let f = 4; f < 10; f += 1) for (let e = 0; e < 4; e += 1)
    assert.equal(ev.innerFrame(split[e], f - 4, 7), ev.innerFrame(layer.frames[0].elements[e], f, 7), `same inner frame at ${f} (element ${e})`);
  console.log("F6 carries nested animation on ok");
}

// Cubics ("C", written by Direct Selection) read as Animate's quadratics where only those are known: same ends, close to the curve.
{
  const x = require("./fla/xfl.js");
  const path = [["M", 0, 0], ["C", 0, -100, 100, -100, 100, 0], ["L", 100, 50]];
  const q = x.asQuads(path);
  assert(q.every((c) => c[0] !== "C"), "no cubics left");
  assert.deepEqual(q[q.length - 2].slice(-2), [100, 0], "the cubic's end kept");
  assert.deepEqual(q[q.length - 1], ["L", 100, 50]);
  const bez = (t) => { const u = 1 - t; return [3 * u * t * t * 100 + t * t * t * 100, 3 * u * u * t * -100 + 3 * u * t * t * -100]; };
  const samples = Array.from({ length: 2001 }, (_, i) => bez(i / 2000));
  const offCurve = (px, py) => Math.min(...samples.map(([sx, sy]) => Math.hypot(sx - px, sy - py)));
  assert(q.length > 3, "split into several quadratics");
  for (const c of q) if (c[0] === "Q") assert(offCurve(c[3], c[4]) < 0.1, `piece end ${c[3]},${c[4]} on the curve`);
  assert.strictEqual(x.asQuads([["M", 0, 0], ["Q", 1, 1, 2, 0]])[1][0], "Q", "a path without cubics is the same");
  const shape = { fills: [{ paths: [path] }], strokes: [] };
  assert(x.quadShape(shape).fills[0].paths[0].every((c) => c[0] !== "C"));
}
console.log("cubics ok");

// Swap's link: a linked part moved on one keyframe (or inside a tween) moves on every keyframe, its own animation kept.
{
  const head = (tx, linked = true) => ({ ...inst(tx), item: "H", swapLinked: linked });
  const other = inst(500);
  const base = L([{ i: 0, d: 10, elements: [head(0), other], tween: "motion" }, { i: 10, d: 10, elements: [head(100), other] }]);
  const before = new Map([["S", { name: "S", layers: [base], length: 20 }]]);
  const was = (name) => before.get(name);
  // on a keyframe: +7 x on key 10 -> key 0 too
  const moved = o.setMatrix(base, 10, 0, [1, 0, 0, 1, 107, 0]);
  const out = o.carryLinkedMoves(was, new Map([["S", { name: "S", layers: [moved], length: 20 }]]));
  const fr = out.get("S").layers[0].frames;
  assert.equal(fr.length, 2); assert.equal(fr[0].elements[0].m[4], 7); assert.equal(fr[1].elements[0].m[4], 107); assert.equal(fr[0].elements[1].m[4], 500, "others stay");
  // inside the tween at frame 5 (shows x 50): moved to 53 -> no new keyframe, +3 on both keys
  const mid = o.setMatrix(base, 5, 0, [1, 0, 0, 1, 53, 0]);
  assert.equal(mid.frames.length, 3);
  const out2 = o.carryLinkedMoves(was, new Map([["S", { name: "S", layers: [mid], length: 20 }]])).get("S").layers[0];
  assert.equal(spans(out2), "0+10t 10+10"); assert.ok(Math.abs(out2.frames[0].elements[0].m[4] - 3) < 1e-9 && Math.abs(out2.frames[1].elements[0].m[4] - 103) < 1e-9);
  // scaled by 2 about its own origin on key 0 -> key 10 scaled the same in its own space
  const sc = o.setMatrix(base, 0, 0, [2, 0, 0, 2, 0, 0]);
  const f3 = o.carryLinkedMoves(was, new Map([["S", { name: "S", layers: [sc], length: 20 }]])).get("S").layers[0].frames;
  assert.deepEqual(f3[1].elements[0].m, [2, 0, 0, 2, 100, 0]);
  // unlinked: only the keyframe edited
  const off = L(base.frames.map((k) => ({ ...k, elements: [ { ...k.elements[0], swapLinked: false }, other ] })));
  const offMoved = o.setMatrix(off, 10, 0, [1, 0, 0, 1, 107, 0]);
  const f4 = o.carryLinkedMoves(() => ({ layers: [off] }), new Map([["S", { name: "S", layers: [offMoved], length: 20 }]])).get("S").layers[0].frames;
  assert.equal(f4[0].elements[0].m[4], 0);
  // a non-linked part moved with it changes nothing else (not carried)
  const both = o.setMatrix(o.setMatrix(base, 10, 0, [1, 0, 0, 1, 107, 0]), 10, 1, [1, 0, 0, 1, 510, 0]);
  const f5 = o.carryLinkedMoves(was, new Map([["S", { name: "S", layers: [both], length: 20 }]])).get("S").layers[0].frames;
  assert.equal(f5[0].elements[0].m[4], 0, "two parts changed in one key: left as done");
  // the chain button
  const unl = o.setSwapLinked(base, "H", false); assert.ok(unl.frames.every((k) => k.elements[0].swapLinked === false && k.elements[1].swapLinked === undefined));
  console.log("swap link ok");
}
// Swap's link: a keyframe of another size (resized before the swap, or while the chain was off) is put in step; the file's own animation stays.
{
  const near = (m, want, what) => m.forEach((v, n) => assert.ok(Math.abs(v - want[n]) < 1e-6, `${what}: ${m} / ${want}`));
  const inc = { ...inst(0), item: "N" }, half = [0.5, 0, 0, 0.5, 10, 20];
  const mul = (a, b) => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
  const key = (i, d, m, tween) => ({ i, d, elements: [{ ...inst(0), m }], ...(tween ? { tween } : {}) });
  // The file: a nod (turn), a squash and a move.
  const turn = [Math.cos(0.2), Math.sin(0.2), -Math.sin(0.2), Math.cos(0.2), 30, 5], squash = [1.1, 0, 0, 0.8, 0, 12], own = [I, turn, squash, [1, 0, 0, 1, 40, 0]];
  const file = L([key(0, 5, own[0], "motion"), key(5, 5, own[1], "motion"), key(10, 5, own[2], "motion"), key(15, 5, own[3])]);
  const mats = (l) => l.frames.map((k) => k.elements[0].m);
  const carry = (old, now, f = file) => o.carryLinkedMoves(() => ({ layers: [old] }), new Map([["S", { name: "S", layers: [now], length: 20 }]]), () => (f ? { layers: [f] } : undefined)).get("S").layers[0];
  // resized on the first keyframe, then swapped there
  const fix = [0.8, 0, 0, 0.8, 7, -3], early = o.setMatrix(file, 0, 0, fix);
  const swapped = o.levelLinked(o.swapSymbolFit(early, "A", inc, half), 0, 0, o.fileLayerOf([early], 0, [file]));
  mats(swapped).forEach((m, n) => near(m, mul(own[n], mul(fix, half)), `swapped after a resize, key ${n}`));
  // swapped on another keyframe: that one's size counts
  mats(o.levelLinked(o.swapSymbolFit(early, "A", inc, half), 10, 0, file)).forEach((m, n) => near(m, mul(own[n], half), `swapped on key 3, key ${n}`));
  // nothing resized: the swap is as it was, the same layer
  const plain = o.swapSymbolFit(file, "A", inc, half);
  assert.equal(o.levelLinked(plain, 0, 0, file), plain, "in step already");
  // a saved pose with one odd keyframe: the next resize (on it, or on another keyframe, or inside a tween) makes them one size
  const odd = o.swapSymbolFit(early, "A", inc, half), big = [1.5, 0, 0, 1.5, 0, 0];
  mats(carry(odd, o.setMatrix(odd, 0, 0, mul(mats(odd)[0], big)))).forEach((m, n) => near(m, mul(own[n], mul(mul(fix, half), big)), `resized on the odd key, key ${n}`));
  mats(carry(odd, o.setMatrix(odd, 15, 0, mul(mats(odd)[3], big)))).forEach((m, n) => near(m, mul(own[n], mul(half, big)), `resized on another key, key ${n}`));
  const inTween = carry(odd, o.setMatrix(odd, 12, 0, mul(o.resolveElements(odd, 12)[0].m, big)));
  assert.equal(inTween.frames.length, 4, "no keyframe left in the tween");
  mats(inTween).forEach((m, n) => { const want = mul(own[n], mul(half, big)); assert.ok(Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(want[0], want[1])) < 0.01, `in a tween, key ${n}`); });
  // a move puts the odd one in step too, and moves the others by as much on screen
  const m0 = mats(plain), moved = carry(plain, o.setMatrix(plain, 5, 0, [...m0[1].slice(0, 4), m0[1][4] + 6, m0[1][5] + 2]));
  mats(moved).forEach((m, n) => near(m, [...m0[n].slice(0, 4), m0[n][4] + 6, m0[n][5] + 2], `moved, key ${n}`));
  // the chain turned on: every keyframe as the one picked, also one only moved
  const loose = o.setMatrix(o.setSwapLinked(plain, "N", false), 10, 0, [...m0[2].slice(0, 4), m0[2][4] + 50, m0[2][5]]);
  mats(o.levelLinked(o.setSwapLinked(loose, "N", true), 0, 0, file, true)).forEach((m, n) => near(m, m0[n], `chain on, key ${n}`));
  assert.equal(o.levelLinked(o.setSwapLinked(loose, "N", true), 0, 0, file).frames[2].elements[0].m[4], m0[2][4] + 50, "a move made by hand stays unless the chain is turned on");
  // keyframes moved along by inserted frames are still known by their number; one added in a tween by the tween
  const later = o.insertFrames(odd, 2, 4);
  mats(carry(later, o.setMatrix(later, 0, 0, mul(mats(later)[0], big)))).forEach((m, n) => near(m, mul(own[n], mul(mul(fix, half), big)), `frames inserted, key ${n}`));
  const extra = o.insertKeyframe(plain, 7), ex = o.setMatrix(o.setSwapLinked(extra, "N", false), 7, 0, mul(mats(extra)[2], big));
  const at7 = mats(o.levelLinked(o.setSwapLinked(ex, "N", true), 0, 0, file, true))[2], was7 = mats(extra)[2];
  at7.forEach((v, n) => assert.ok(Math.abs(v - was7[n]) < 0.6, `a keyframe added in a tween: ${at7} / ${was7}`));
  // no layer in the file: the size only, about the transformation point, its own turn kept
  const mine = L([key(0, 5, I), key(5, 5, [0, 0.7, -0.7, 0, 60, 0])]);
  const bare = o.levelLinked(o.swapSymbol(mine, "A", { ...inc, pivot: [10, 0] }, 1, true), 0, 0, undefined);
  near(mats(bare)[1], [0, 1, -1, 0, 60, -3], "size only"); near(mats(bare)[0], I, "the picked one stays");
  // Swap with Copied Part links too: a resize then goes to every keyframe
  const clip = o.swapSymbol(file, "A", inc, 0.5, true);
  mats(carry(clip, o.setMatrix(clip, 0, 0, mul(mats(clip)[0], big)))).forEach((m, n) => near(m, mul(own[n], [0.75, 0, 0, 0.75, 0, 0]), `copied part, key ${n}`));
  // the part twice on a keyframe (two eyes): never made one size
  const two = L([{ i: 0, d: 5, elements: [{ ...inst(0), swapLinked: true }, { ...inst(50), m: [0.6, 0, 0, 0.6, 50, 0], swapLinked: true }] }]);
  assert.equal(o.levelLinked(two, 0, 0, undefined), two);
  // the file's layer: by its name there, layers of one name in their order
  const named = (name, fileName) => ({ ...file, name, ...(fileName === undefined ? {} : { fileName }) });
  const F = [named("Hand"), named("Head"), named("Hand")];
  assert.equal(o.fileLayerOf([named("Hand"), named("Face", "Head"), named("Hand")], 2, F), F[2]); assert.equal(o.fileLayerOf([named("Face", "Head")], 0, F), F[1]);
  assert.equal(o.fileLayerOf([named("Head copy", ""), named("Head")], 0, F), undefined);
  console.log("swap link, keyframes in step ok");
}
// Swap, Without Animation: the new part is held on one drawing (graphic, single frame) on every keyframe; With Animation keeps its own way of playing
{
  const layer = L([{ i: 0, d: 5, elements: [inst(0)] }, { i: 5, d: 5, elements: [inst(10)] }]);
  const clip = { k: "instance", item: "B", symbolType: "movie clip", m: [1,0,0,1,0,0], pivot: [0,0], loop: "loop", first: 0 };
  const held = o.swapSymbolFit(layer, "A", clip, I, true, true);
  assert.ok(held.frames.every((k) => k.elements[0].item === "B" && k.elements[0].symbolType === "graphic" && k.elements[0].loop === "single frame" && k.elements[0].first === 0), "held still on frame 0");
  const fromGraphic = o.swapSymbolFit(layer, "A", { ...clip, symbolType: "graphic", loop: "play once", first: 7 }, I, true, true);
  assert.equal(fromGraphic.frames[0].elements[0].first, 7, "a graphic is held on its own first frame");
  const playing = o.swapSymbolFit(layer, "A", clip, I, true);
  assert.ok(playing.frames.every((k) => k.elements[0].symbolType === "movie clip" && k.elements[0].loop === "loop"), "with animation: its own way of playing");
  console.log("swap without animation ok");
}
