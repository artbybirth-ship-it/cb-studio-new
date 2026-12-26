// More undo paths after Swap: swap → move the linked head → ⌘Z step by step; swap → click empty stage → ⌘Z; swap → Esc to the scene → ⌘Z;
// and the scene-level swap undone with the pose open afterwards. Checks the saved head and the pixels.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep, pickFromOther } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/undo2/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const head = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return "file"; const tl = Object.values(e.symbols)[0]; const el = tl.layers.find((l) => l.name === "Layer_1").frames[0].elements[0]; return `${el.item.split("/").pop()}@${el.m[5].toFixed(1)}`; };
const FILE = new Set(["file", "Symbol 51 copy 3@0.0"]);
const page = await launch({ profile: S + "chrome-undo2-" + Date.now(), port: 9586 });
let clip;
const look = async (name) => { await page.move(5, 5); await sleep(1200); const r = await page.cmd("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } }); writeFileSync(OUT + name + ".png", Buffer.from(r.result.data, "base64")); return r.result.data; };
const undoKey = async () => { await page.key("z", "KeyZ", 90, 4); await sleep(2500); };
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  clip = { x: box[0] + box[2] * 0.1, y: box[1] - 20, width: box[2] * 0.8, height: box[3] * 0.35 };
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  const open = async () => { await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2); if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open"); await sleep(4000); };
  const pick = async () => { for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) return true; } return false; };
  const swap = async (sel) => { await page.clickSel(".cb-swap-on-part"); await sleep(800); await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(1200); await (sel === OTHER ? pickFromOther(page) : page.clickSel(sel)); await sleep(400); if (await page.count(".cb-swap-ok")) await page.clickSel(".cb-swap-ok"); await sleep(3500); };
  const OTHER = ".cb-swap-others .cb-swap-card:not([aria-disabled=true])";
  await open();
  const file = await look("0_file");
  // 1) swap, move the linked head twice, then ⌘Z three times
  await pick(); await swap(OTHER); const s1 = head();
  for (let i = 0; i < 2; i += 1) { await page.key("ArrowDown", "ArrowDown", 40, 8); await sleep(1500); }
  const moved = head(); console.log("swapped", s1, "moved", moved);
  await undoKey(); check("1: ⌘Z undoes the second move", head() !== moved && head() !== s1, head());
  await undoKey(); check("1: ⌘Z undoes the first move", head() === s1, head());
  await undoKey(); check("1: ⌘Z undoes the swap (saved)", FILE.has(head()), head());
  // the head stays picked after ⌘Z (as in Animate): let it go so the picture has no selection frame
  await page.click(box[0] - 150, box[1] + box[3] * 0.5); await sleep(800);
  check("1: ...and the stage shows the old head", (await look("1_undone")) === file);
  // 2) swap, click empty stage (let go), ⌘Z
  await pick(); await swap(OTHER);
  await page.click(box[0] - 150, box[1] + box[3] * 0.5); await sleep(800);
  check("2: part let go", (await page.count(".cb-swap-on-part")) === 0);
  await undoKey(); check("2: ⌘Z after letting go undoes the swap", FILE.has(head()) && (await look("2_undone")) === file, head());
  // 3) swap, Esc to the scene, ⌘Z there
  await pick(); await swap(OTHER);
  await page.key("Escape", "Escape", 27); await sleep(800); await page.key("Escape", "Escape", 27); await sleep(3000);
  const onScene = await page.js("!document.querySelector('[data-testid=native-editor] [data-testid=stage]')");
  check("3: back on the scene", onScene);
  const swappedScene = await look("3_scene_swapped");
  await undoKey(); await sleep(2000);
  check("3: ⌘Z on the scene undoes the swap", FILE.has(head()), head());
  check("3: ...and the scene shows the old head", (await look("3_scene_undone")) !== swappedScene);
  await page.shot(OUT + "3_scene_full.png");
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
