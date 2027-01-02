// lib/smart/setup.ts (Scene setup and Auto place): pose guesses, sizes by depth, feet on the spot, facing each other, what may be saved.
const assert = require("assert");
const S = require("./setup.js");

const near = (a, b, note) => assert.ok(Math.abs(a - b) < 0.01, `${note || ""} ${a} != ${b}`);
const poses = S.guessPoses([
  { id: "a", name: "Talking front", units: 1550 }, { id: "b", name: "Sad front", units: 1546 }, { id: "c", name: "Walking side", units: 1500 },
  { id: "d", name: "Writing 34th", units: 790 }, { id: "e", name: "Having food", units: 1247 }, { id: "f", name: "Happy Lypsync front", units: 304 },
  { id: "g", name: "Titu 09", units: null },
]);
assert.deepStrictEqual(poses.a, { faces: "front", kind: "standing", size: 100 });
assert.deepStrictEqual(poses.c, { faces: "left", kind: "walking", size: 97 });
assert.deepStrictEqual(poses.d, { faces: "left", kind: "sitting", size: 51 }, "drawn height against standing");
assert.deepStrictEqual(poses.e, { faces: "left", kind: "sitting", size: 70 }, "drawn larger than a sitting person: the usual 70");
assert.strictEqual(poses.f.kind, "face");
assert.strictEqual(poses.g.kind, "standing");
assert.strictEqual(S.defaultPose([{ id: "f", name: "Happy Lypsync front" }, { id: "b", name: "Sad front" }, { id: "a", name: "Talking front" }], poses), "a");

const setup = { name: "Room", back: { x: 0.3, y: 0.6, h: 0.3 }, front: { x: 0.7, y: 0.9, h: 0.6 }, spots: [] };
const picture = { left: 0, top: 0, width: 1920, height: 1080 };
near(S.adultHeight(setup, 0.6, picture), 324, "back");
near(S.adultHeight(setup, 0.9, picture), 648, "front");
near(S.adultHeight(setup, 0.75, picture), 486, "between");

const one = (x, faces, extra = {}) => ({ height: 100, flip: true, pose: { faces, kind: "standing", size: 100 }, ink: { x0: 0.2, y0: 0.05, x1: 0.6, y1: 0.95 }, sourceWidth: 720, sourceHeight: 960, spot: { id: `s${x}`, name: "s", x, y: 0.9 }, ...extra });
const [left, right] = S.placeCharacters(setup, picture, [one(0.25, "left"), one(0.75, "right")]);
assert.strictEqual(left.flipX, true, "on the left, facing left: turned round");
assert.strictEqual(right.flipX, true, "on the right, facing right: turned round");
for (const [placed, spot] of [[left, 0.25], [right, 0.75]]) {
  // The drawing's height, its feet and its middle, as the stage shows them.
  near(0.9 * 960 * placed.scale, 648, "height");
  near(placed.y + (0.95 - 0.5) * 960 * placed.scale, 972, "feet");
  near(placed.x + (placed.flipX ? -1 : 1) * (0.4 - 0.5) * 720 * placed.scale, spot * 1920, "middle");
}
const [keeps, front] = S.placeCharacters(setup, picture, [one(0.25, "right"), one(0.75, "front")]);
assert.strictEqual(keeps.flipX, false);
assert.strictEqual(front.flipX, false, "facing front is never mirrored");
assert.strictEqual(S.placeCharacters(setup, picture, [one(0.25, "left", { flip: false })])[0].flipX, false, "may not be flipped");
// A child, and a sitting pose.
const [child] = S.placeCharacters(setup, picture, [one(0.5, "front", { height: 60, pose: { faces: "front", kind: "sitting", size: 50 } })]);
near(0.9 * 960 * child.scale, 648 * 0.6 * 0.5, "child sitting");

assert.ok(S.cleanBackground(S.newBackgroundSetup("Room")));
assert.strictEqual(S.cleanBackground({ back: { x: 0, y: 0, h: 0.2 } }), null);
assert.strictEqual(S.cleanCharacter({ height: "tall", poses: {} }), null);
assert.strictEqual(S.cleanCharacter({ height: 100, poses: { a: { faces: "up", kind: "standing", size: 100 } } }), null);
assert.deepStrictEqual(S.cleanCharacter({ name: "T", height: 500, poses: {} }), { name: "T", height: 300, flip: true, poses: {} });
console.log("smart_place: all passed");
