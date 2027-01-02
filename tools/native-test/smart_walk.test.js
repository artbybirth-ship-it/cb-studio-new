// Storyboard, walking in and out: when (lib/smart/script timeline), where and how long (lib/smart/setup walkPath), and a pose's feet (lib/smart/walk walkOf).
const assert = require("assert"), fs = require("fs"), path = require("path");
const S = require("./smart/script.js"), P = require("./smart/setup.js");
const walk = { speed: 0.4, down: 0.1, to: "left", rest: 300 };
const poses = [{ id: "talk", name: "Talking 34th", faces: "left", kind: "standing", size: 100 }, { id: "walk", name: "walk 34th", faces: "left", kind: "walking", size: 97, walk }, { id: "back", name: "walk back 34th", faces: "left", kind: "walking", size: 97, walk }, { id: "tray", name: "Titu 12", faces: "left", kind: "standing", size: 100, walk }];
const line = (character, pose, seconds, more = {}) => ({ character, pose, seconds, together: false, enters: false, leaves: false, speaks: true, ...more });
const plan = (lines) => S.timeline(lines, () => poses, 30), of = (made, who) => made.blocks.filter((b) => b.character === who).map((b) => [b.pose, b.from, b.to, b.still ? "still" : b.moves ? `${b.moves.way} ${b.moves.share}` : "", b.line]);
const gapless = (made, who) => made.blocks.filter((b) => b.character === who).forEach((b, i, all) => { assert.ok(b.to > b.from); if (i) assert.ok(b.from >= all[i - 1].to, "no overlap on a layer"); });

// Only walking in: the line's own time.
let made = plan([line("a", "talk", 2), line("b", "walk", 2, { enters: true, speaks: false, walk: { pose: "walk", frames: 60 } }), line("b", "talk", 1)]);
assert.deepStrictEqual(of(made, "b"), [["walk", 60, 120, "in 1", 1], ["talk", 120, 150, "", 2], ["talk", 150, 165, "still", null]]);
// Speaks after coming in: it walks while the other still speaks, and nobody waits.
made = plan([line("a", "talk", 3), line("b", "talk", 1, { enters: true, walk: { pose: "walk", frames: 60 } })]);
assert.deepStrictEqual(of(made, "b").slice(0, 2), [["walk", 30, 90, "in 1", null], ["talk", 90, 120, "", 1]]);
assert.deepStrictEqual(made.spans, [{ from: 0, to: 90 }, { from: 90, to: 120 }], "the line (and its voice) stays where it was");
// Little time before it: it is part of the way in already.
made = plan([line("a", "talk", 1), line("b", "talk", 1, { enters: true, walk: { pose: "walk", frames: 60 } })]);
assert.deepStrictEqual(of(made, "b")[0], ["walk", 0, 30, "in 0.5", null]);
// Opens the scene: gets the time.
made = plan([line("b", "talk", 1, { enters: true, walk: { pose: "walk", frames: 60 } })]);
assert.deepStrictEqual([made.spans[0].from, of(made, "b")[0][2]], [60, 60]);
// Speaks while it walks: there at the line's end; a longer line goes on standing, still holding what it carries.
made = plan([line("a", "talk", 3), line("b", "tray", 1, { enters: true, walk: { pose: "tray", frames: 60 } })]);
assert.deepStrictEqual(of(made, "b")[0], ["tray", 60, 120, "in 1", 1]);
assert.ok(made.blocks.filter((b) => b.character === "b")[1].rest, "feet together afterwards");
made = plan([line("a", "talk", 3), line("b", "walk", 4, { enters: true, walk: { pose: "walk", frames: 60 } })]);
assert.deepStrictEqual(of(made, "b").slice(0, 2), [["walk", 90, 150, "in 1", 1], ["talk", 150, 210, "", 1]]);
// Going: after its words, seen to the end, then gone.
made = plan([line("a", "talk", 1), line("b", "talk", 1, { leaves: true, walk: { pose: "back", frames: 60 } })]);
assert.deepStrictEqual(of(made, "b").slice(1), [["talk", 30, 60, "", 1], ["back", 60, 120, "out 1", null]]);
assert.strictEqual(made.length, 135);
made = plan([line("b", "back", 2, { leaves: true, speaks: false, walk: { pose: "back", frames: 60 } }), line("a", "talk", 1)]);
assert.deepStrictEqual(of(made, "b"), [["back", 0, 60, "out 1", 0]]);
// No walking pose: as before, just there.
made = plan([line("a", "talk", 1), line("b", "talk", 1, { enters: true })]);
assert.deepStrictEqual(of(made, "b")[0], ["talk", 30, 60, "", 1]);
for (const who of ["a", "b"]) gapless(made, who);

// Which pose, which side.
assert.deepStrictEqual([S.walkPose("talk", poses, false).id, S.walkPose("talk", poses, true).id, S.walkPose("tray", poses, false).id], ["walk", "back", "tray"]);
assert.strictEqual(S.sideOf({ who: "Sharma ji", action: "walks in from the left" }, []), "left");
assert.strictEqual(S.sideOf({ who: "Sharma ji", action: "walks in" }, ["Titu on the left making tea. Sharma ji walks in from the right."]), "right");
assert.strictEqual(S.sideOf({ who: "Titu", action: "walks in" }, ["Titu on the left making tea. Sharma ji walks in from the right."]), undefined);

// Where: off the stage to the spot, as fast as the feet, the right way round.
const setup = { name: "x", back: { x: 0.3, y: 0.7, h: 0.3 }, front: { x: 0.7, y: 0.95, h: 0.6 }, spots: [] }, box = { left: 0, top: 0, width: 1920, height: 1080 };
const who = { height: 100, flip: true, pose: poses[1], ink: { x0: 0.3, y0: 0.05, x1: 0.7, y1: 0.95 }, sourceWidth: 720, sourceHeight: 960, spot: { id: "s", name: "s", x: 0.8, y: 0.9 } };
const right = P.walkPath(setup, box, { width: 1920 }, who, walk, "in");
assert.deepStrictEqual([right.side, right.on.flipX], ["right", false]); assert.ok(right.out.x - 144 * right.out.scale > 1920, "all of it outside"); assert.ok(right.out.scale >= right.on.scale * 0.84, "not much smaller"); assert.ok(right.out.y < right.on.y && right.out.scale < right.on.scale, "comes nearer");
const left = P.walkPath(setup, box, { width: 1920 }, who, walk, "in", "left"); assert.deepStrictEqual([left.side, left.on.flipX], ["left", true]); assert.ok(left.seconds > right.seconds * 2);
assert.deepStrictEqual([P.walkPath(setup, box, { width: 1920 }, who, walk, "out").on.flipX], [true], "out to the right: turned round");
assert.strictEqual(P.walkPath(setup, box, { width: 1920 }, { ...who, flip: false }, walk, "out", "right").side, "left", "may not be mirrored: only the way it is drawn");
const tall = P.adultHeight(setup, 0.9, box) * 0.97, moved = Math.abs(right.out.x - right.on.x); assert.ok(Math.abs(moved / right.seconds / tall - 0.4) < 0.05, "feet and character at one speed");

// The feet: a made-up walker, 40 wide and 200 tall, its planted foot going right by 3 a drawing.
const ts = require(process.env.TS || path.join(__dirname, "../../frontend/node_modules/typescript")), source = fs.readFileSync(process.env.WALK || path.join(__dirname, "../../frontend/lib/smart/walk.ts"), "utf8");
const mod = { exports: {} }; new Function("module", "exports", "require", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports, () => ({}));
const draw = (foot, swing) => { const width = 200, height = 260, ink = new Uint8Array(width * height), box = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y += 1) for (let x = Math.round(x0); x < x1; x += 1) ink[y * width + x] = 1; }; box(80, 20, 120, 180); if (foot != null) { box(foot, 180, foot + 16, 220); box(swing, 180, swing + 14, 212); } else box(85, 180, 115, 220); return { width, height, ink }; };
const pass = [0, 1].flatMap(() => Array.from({ length: 15 }, (_, i) => draw(70 + i * 3, 112 - i * 3)));
const seen = mod.exports.walkOf(pass, 1000 / 30);
assert.strictEqual(seen.to, "left"); assert.ok(Math.abs(seen.speed - (3 / 200) * 30) < 0.03, String(seen.speed)); assert.ok(Math.abs(seen.rest - 7 * 33.3) < 40, String(seen.rest));
assert.strictEqual(mod.exports.walkOf(Array.from({ length: 30 }, () => draw(null)), 1000 / 30), null, "standing is not walking");
console.log("smart_walk: all passed");
