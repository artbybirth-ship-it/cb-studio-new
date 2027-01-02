// lib/smart/script.ts (script to storyboard): reading a script as plain lines, a copied table or a Markdown one; who, where, poses, times.
// Run: see tools/native-test/smart_place.test.js (compile lib/smart/script.ts with --rootDir lib, this file next to smart/script.js).
const assert = require("assert");
const T = require("./smart/script.js");
const S = require("./smart/setup.js");

const names = { titu: ["thumbs up", "Sad front", "Counting cash", "Talking Front", "Talking 34th", "confused 34th", "Namaste front", "writing 34th sitting", "Titu 09", "Titu 12", "Titu 14", "Titu 15"],
  dhruv: ["Sad Front 01DH", "Laughing Front 04DH", "Talking 34 Th 05DH", "Writing 34 Th 07DH", "Angry Front 08DH", "Clapping 34 Th 09DH", "Talking Front 10DH", "Walking 34 Th 11DH"],
  sharma: ["Front talk", "Front sad", "Angry 34th", "One third talk", "Frightened 34th", "confused 34th", "walk 34th", "Side Walk", "Idea pose 34th", "Sitting and talk 34th", "walk back 34th"],
  sardar: ["Happy Lypsync 3/4th 01SR", "Angry 07SR", "Giggling 08SR", "Annyoed 09SR", "Talking 3/4th 10SR", "Denaying 11SR", "Talking Front 12SR", "Talking On Phone 13SR", "Thumbs Up 15SR"] };
const characters = [{ id: "titu", name: "Titu" }, { id: "dhruv", name: "Dhruv DH" }, { id: "sharma", name: "Sharma ji" }, { id: "sardar", name: "Sardar SR" }];
const posesOf = (id) => { const guess = S.guessPoses(names[id].map((name) => ({ id: name, name, units: null }))); return names[id].map((name) => ({ id: name, name, ...guess[name] })); };
const isName = (name) => Boolean(T.characterOf(name, characters));
const read = (text) => T.readScript(text, isName);

// ---- the three ways to paste the same scene
const lines = [["Titu", "Titu 14 (making tea)", "Chai garam!"], ["Sharma ji", "walk 34th", "*(walks in)*"], ["Sharma ji", "One third talk", "Arre Titu: ek chai pilao!"]];
const forms = {
  plain: "TITU KI CHAI\n\nSCENE 1: Morning, Street\n*Titu on the left making tea. Sharma ji walks in from the right.*\nTitu (Titu 14 (making tea)): Chai garam!\nSharma ji (walk 34th): [walks in]\nSharma ji (One third talk): Arre Titu: ek chai pilao!\n\nTHE END",
  markdown: "TITU KI CHAI\n\n## Scene 1: Morning, **Street**\n*Titu on the left making tea. Sharma ji walks in from the right.*\n\n| # | Character | Pose | Dialogue |\n|---|---|---|---|\n" + lines.map((l, i) => `| ${i + 1} | ${l.join(" | ")} |`).join("\n") + "\n\nTHE END",
  copied: "TITU KI CHAI\n\nScene 1: Morning, Street\n(Titu on the left making tea. Sharma ji walks in from the right.)\n#\tCharacter\tPose\tDialogue\n" + lines.map((l, i) => [i + 1, l[0], l[1], l[2].replace(/\*/g, "")].join("\t")).join("\n") + "\n\nTHE END",
};
for (const [form, text] of Object.entries(forms)) {
  const got = read(text);
  assert.strictEqual(got.scenes.length, 1, form);
  assert.strictEqual(got.scenes[0].title, "Morning, Street", form);
  assert.deepStrictEqual(got.unused, ["TITU KI CHAI", "THE END"], form);
  assert.deepStrictEqual(got.scenes[0].notes, ["Titu on the left making tea. Sharma ji walks in from the right."], form);
  assert.deepStrictEqual(got.scenes[0].lines, [
    { who: "Titu", pose: "Titu 14 (making tea)", text: "Chai garam!", action: "", together: false },
    { who: "Sharma ji", pose: "walk 34th", text: "", action: "walks in", together: false },
    { who: "Sharma ji", pose: "One third talk", text: "Arre Titu: ek chai pilao!", action: "", together: false }], form);
}
// ---- a name above its dialogue, wrapped lines, several at once, Hindi
const other = read("INT. LIVING ROOM - DAY\n\nSHARMA JI\n(angry)\nKya hua\nbhai?\n\nTitu, Dhruv & Sardar ji (Talking Front, Angry Front 08DH, Denaying 11SR): (together) Pehle paise!\n\nसीन 2: Balcony\nटीटू: नमस्ते जी\n");
assert.strictEqual(other.scenes.length, 2);
assert.deepStrictEqual(other.scenes[0].lines[0], { who: "SHARMA JI", pose: "", text: "Kya hua bhai?", action: "angry", together: false });
assert.deepStrictEqual(other.scenes[0].lines.slice(1).map((l) => [l.who, l.pose, l.together]), [["Titu", "Talking Front", false], ["Dhruv", "Angry Front 08DH", true], ["Sardar ji", "Denaying 11SR", true]]);
assert.strictEqual(T.characterOf("टीटू", characters), "titu");
assert.strictEqual(T.characterOf("Sardar ji", characters), "sardar");
assert.strictEqual(T.characterOf("Policeman", characters), "");
assert.strictEqual(read("Titu: hello").scenes.length, 1, "no scene heading: one scene");
assert.strictEqual(read("").scenes.length, 0);

// ---- backgrounds: the longest name
const pictures = ["Balcony", "Bed Room", "Bed room kids", "Living Room", "drawing room"].map((name) => ({ name }));
const at = (title) => T.pictureOf({ title, notes: [], lines: [] }, pictures)?.name;
assert.strictEqual(at("Evening, Bed room kids"), "Bed room kids");
assert.strictEqual(at("BEDROOM - night"), "Bed Room");
assert.strictEqual(at("Office"), undefined);

// ---- poses
const find = (who, text) => T.findPose(text, posesOf(who));
assert.strictEqual(find("titu", "Titu 14 (making tea)"), "Titu 14");
assert.strictEqual(find("sardar", "Annoyed"), "Annyoed 09SR");
assert.strictEqual(find("sardar", "Talking 34th"), "Talking 3/4th 10SR");
assert.strictEqual(find("dhruv", "laugh"), "Laughing Front 04DH");
assert.strictEqual(find("titu", "flying"), "");
const pose = (who, line, others = true) => T.poseFor({ who, pose: "", text: "", action: "", together: false, ...line }, posesOf(who), others);
assert.deepStrictEqual(pose("titu", { text: "Chai lo" }), { pose: "Talking 34th", missing: false });
assert.deepStrictEqual(pose("titu", { text: "Chai lo" }, false), { pose: "Talking Front", missing: false });
assert.strictEqual(pose("titu", { text: "Kitna hua, Dhruv?" }).pose, "confused 34th");
assert.strictEqual(pose("titu", { text: "Bahut dhanyavaad!" }).pose, "Namaste front");
assert.strictEqual(pose("sharma", { action: "walks in" }).pose, "walk 34th");
assert.strictEqual(pose("sharma", { action: "walks away" }).pose, "walk back 34th");
assert.strictEqual(pose("sharma", { action: "angry", text: "Kya hua?" }).pose, "Angry 34th");
assert.deepStrictEqual(pose("titu", { pose: "flying", text: "Chai lo" }), { pose: "Talking 34th", missing: true });

// ---- spots
const setup = { name: "", back: {}, front: {}, spots: [0.8, 0.2, 0.4, 0.6].map((x) => ({ id: `s${x}`, name: "", x, y: 0.8 })) };
const cast = [{ id: "titu", names: ["Titu"] }, { id: "sardar", names: ["Sardar ji"] }, { id: "dhruv", names: ["Dhruv"] }];
const spots = T.spotsFor(setup, ["Titu in the centre, Sardar ji on the left, Dhruv beside Titu."], cast);
assert.strictEqual(spots.sardar.x, 0.2);
assert.ok([0.4, 0.6].includes(spots.titu.x));
assert.strictEqual(new Set(Object.values(spots).map((s) => s.id)).size, 3, "nobody shares a spot");
assert.strictEqual(T.spotsFor(setup, [], cast, { titu: "s0.8" }).titu.x, 0.8);

// ---- times
assert.strictEqual(T.secondsFor({ text: "" }), 2);
assert.ok(T.secondsFor({ text: "Arre Titu, ek kadak chai pilao!" }) > 2.5);
const L = (character, p, more = {}) => ({ character, pose: p, seconds: 2, together: false, enters: false, leaves: false, ...more });
const plan = T.timeline([L("titu", "Titu 14"), L("sharma", "walk 34th", { enters: true }), L("sharma", "One third talk"), L("titu", "Sad front"), L("dhruv", "Talking Front 10DH", { together: true }), L("sharma", "walk back 34th", { leaves: true })], posesOf, 30);
assert.strictEqual(plan.length, 5 * 60 + 15);
const of = (id) => plan.blocks.filter((b) => b.character === id).map((b) => [b.pose, b.from, b.to, b.still]);
assert.deepStrictEqual(of("sharma"), [["walk 34th", 60, 120, false], ["One third talk", 120, 180, false], ["One third talk", 180, 240, true], ["walk back 34th", 240, 300, false]], "not there before walking in, gone after walking away");
assert.deepStrictEqual(of("titu"), [["Titu 14", 0, 60, false], ["Titu 14", 60, 180, true], ["Sad front", 180, 240, false], ["Sad front", 240, 315, true]]);
assert.deepStrictEqual(of("dhruv")[0], ["Talking 34 Th 05DH", 0, 180, true], "waits standing, held still");
assert.deepStrictEqual(of("dhruv")[1], ["Talking Front 10DH", 180, 240, false], "said together");
console.log("all passed");
