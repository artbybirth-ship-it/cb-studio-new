// The sound rules (frontend/lib/audio/sound.ts) and the server's copy (backend/projects/sound.py) give the same pieces.
// Run: node tools/native-test/sound.test.js
const fs = require("fs"), path = require("path"), os = require("os"), assert = require("assert"), { execFileSync } = require("child_process");
const root = path.join(__dirname, "../..");
const ts = require(path.join(root, "frontend/node_modules/typescript"));
const out = ts.transpileModule(fs.readFileSync(path.join(root, "frontend/lib/audio/sound.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
new Function("module", "exports", "require", out)(mod, mod.exports, require);
const { soundPlan, splitSound } = mod.exports;

const sound = (extra) => ({ id: "a", type: "audio", assetUrl: "/a.mp3", startTime: 1, volume: 1, ...extra });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const plan = (objects) => soundPlan(objects, 10, () => 4);

// Stream ends with its span; Event plays to its own end.
near(plan([sound({ actionDurationMs: 1500 })])[0].length, 1.5);
near(plan([sound({ actionDurationMs: 1500, audioSync: "event" })])[0].length, 4);
// Trimmed start: plays from inside the file.
near(plan([sound({ audioInMs: 1000 })])[0].offset, 1);
// Repeat and loop.
assert.strictEqual(plan([sound({ audioRepeat: 2 })]).length, 2);
assert.strictEqual(plan([sound({ audioRepeat: 0 })]).length, 3);
// Stop silences from its frame; Start does not double.
near(plan([sound({}), sound({ id: "s", audioSync: "stop", startTime: 2 })])[0].length, 1);
assert.strictEqual(plan([sound({}), sound({ id: "b", audioSync: "start", startTime: 2 })]).length, 1);
// Split: two halves that play what the whole played.
const [first, second] = splitSound(sound({ actionDurationMs: 4000 }), 2.5, 10, 4, "b");
near(first.actionDurationMs, 1500); near(second.audioInMs, 1500); near(second.startTime, 2.5); near(second.actionDurationMs, 2500);
assert.strictEqual(splitSound(sound({ audioSync: "event" }), 2.5, 10, 4, "b"), null);

// The same scenes, both copies.
let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(random() * list.length)];
const scenes = Array.from({ length: 400 }, () => Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => ({
  id: "s" + i, type: "audio", assetUrl: pick(["/a.mp3", "/b.mp3"]), startTime: pick([0, 0.5, 2, 6.25]),
  volume: pick([0, 0.5, 1, 1.5]), audioInMs: pick([0, 250, 1200, 9000]), actionDurationMs: pick([undefined, 700, 3000, 20000]),
  audioSync: pick([undefined, "stream", "event", "start", "stop"]), audioRepeat: pick([undefined, 1, 3, 0]),
  audioEffect: pick([undefined, "none", "left", "right", "left-to-right", "right-to-left", "fade-in", "fade-out", "custom"]),
  audioEnvelope: pick([undefined, [], [[500, 0.2, 1], [1500, 1, 0.4], [3000, 0, 0]]]),
})));
const file = path.join(os.tmpdir(), `cb-sound-${process.pid}.json`);
fs.writeFileSync(file, JSON.stringify(scenes));
const python = JSON.parse(execFileSync("python3", ["-c", `
import json,sys
sys.path.insert(0, ${JSON.stringify(path.join(root, "backend/projects"))})
from sound import sound_plan
print(json.dumps([sound_plan(o, 10, lambda url: 4 if url == "/a.mp3" else 1.3) for o in json.load(open(${JSON.stringify(file)}))]))
`], { maxBuffer: 1 << 26 }).toString());
fs.unlinkSync(file);
let pieces = 0;
scenes.forEach((objects, n) => {
  const mine = soundPlan(JSON.parse(JSON.stringify(objects)), 10, (url) => (url === "/a.mp3" ? 4 : 1.3));
  assert.strictEqual(mine.length, python[n].length, `scene ${n}: ${mine.length} pieces in the app, ${python[n].length} on the server`);
  mine.forEach((p, i) => {
    const q = python[n][i];
    for (const key of ["at", "offset", "length"]) near(p[key], q[key]);
    assert.strictEqual(p.points.length, q.points.length, `scene ${n} piece ${i}`);
    p.points.forEach((point, j) => point.forEach((v, k) => near(v, q.points[j][k])));
    pieces += 1;
  });
});
console.log(`sound rules: all checks passed (${scenes.length} scenes, ${pieces} pieces the same in the app and on the server)`);
