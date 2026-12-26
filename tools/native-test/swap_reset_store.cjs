// Puts the scratch test character back on Kalu 01KL at (700, 560), playing, with no pose edits.
const fs = require("fs"), f = __dirname + "/swapdata/store.json", st = JSON.parse(fs.readFileSync(f, "utf8"));
const packs = [];
(function walk(v) { if (v && typeof v === "object") { if (Array.isArray(v.actions)) packs.push(v); Object.values(v).forEach(walk); } })(st);
const action = packs.flatMap((c) => c.actions).find((a) => a.id === "upload-2748c474-kallu-character-kalucopy3");
const q = st.projects.find((x) => x.id === "909b76e9-9481-4f15-b53c-fed855234588");
for (const sc of q.scenes) for (const o of sc.editor_data.objects) if (o.type === "character") {
  delete o.nativePose; delete o.nativePoseFit; delete o.sourceStill;
  Object.assign(o, { x: 700, y: 560, name: "Kallu Character KL", characterId: "html5:" + action.characterId, actionName: action.actionName, assetUrl: action.assetUrl, previewUrl: action.thumbUrl, sourceWidth: action.sourceWidth, sourceHeight: action.sourceHeight, actionDurationMs: action.durationMs, sourceParts: [], partReplacements: {}, partOverrides: {} });
}
fs.writeFileSync(f, JSON.stringify(st));
console.log("reset");
