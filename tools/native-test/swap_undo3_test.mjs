// Undo / Redo with the Swap panel open (the search box has the caret): pose and scene; the panel's "In use" follows.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/undo3/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const head = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return "file"; const tl = Object.values(e.symbols)[0]; return tl.layers.find((l) => l.name === "Layer_1").frames[0].elements[0].item.split("/").pop(); };
const FILE = ["file", "Symbol 51 copy 3"];
const page = await launch({ profile: S + "chrome-undo3-" + Date.now(), port: 9587 });
const inUse = () => page.js("[...document.querySelectorAll('.cb-swap-card.current')].map(c=>c.title).join(' / ')");
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  // scene first
  await page.click(cx, cy); await sleep(800);
  await page.clickSel(".cb-swap-on-box"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 240); await sleep(1500);
  const pose0 = obj().actionName;
  await page.clickSel(".cb-swap-own .cb-swap-card:not(.current)", 1); await sleep(300); await page.clickSel(".cb-swap-ok"); await sleep(3000);
  const pose1 = obj().actionName;
  await page.clickSel(".cb-swap-on-box"); await sleep(1500);
  console.log("scene in use:", await inUse(), "focus:", await page.js("document.activeElement?.tagName"));
  check("scene: panel reopened, search has the caret", (await page.js("document.activeElement?.closest('.cb-swap-search')!=null")));
  await page.key("z", "KeyZ", 90, 4); await sleep(3000);
  check("scene: ⌘Z with the panel open undoes the swap", obj().actionName === pose0, [pose0, pose1, obj().actionName]);
  await sleep(1500);
  check("scene: In use follows", (await inUse()).startsWith(pose0), await inUse());
  await page.key("z", "KeyZ", 90, 4 | 8); await sleep(3000);
  check("scene: ⌘⇧Z redoes", obj().actionName === pose1, obj().actionName);
  await page.key("z", "KeyZ", 90, 4); await sleep(3000);
  check("scene: back on the first pose", obj().actionName === pose0, obj().actionName);
  await page.clickSel(".cb-swap-back"); await sleep(500);
  // in the pose
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(4000);
  for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) break; }
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(1500);
  await page.clickSel(".cb-swap-others .cb-swap-card:not([aria-disabled=true])"); await sleep(400); await page.clickSel(".cb-swap-ok"); await sleep(3500);
  const swapped = head();
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(1500);
  console.log("pose in use:", await inUse());
  await page.key("z", "KeyZ", 90, 4); await sleep(3000);
  check("pose: ⌘Z with the panel open undoes the swap", FILE.includes(head()), [swapped, head()]);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7 && document.querySelector('.cb-swap-own .cb-swap-card.current')", 120); await sleep(1500);
  check("pose: panel stays open, In use follows (Kalu 01KL's head)", (await page.count(".cb-swap-panel")) === 1 && (await inUse()).startsWith("Kalu 01KL"), await inUse());
  await page.shot(OUT + "pose_after_undo.png");
  // a card picked after the undo still swaps
  await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])"); await sleep(400); await page.clickSel(".cb-swap-ok"); await sleep(3500);
  check("pose: a swap right after the undo works", !FILE.includes(head()), head());
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.clickSel(".cb-swap-own .cb-swap-card"); // focus a card (not the search box)
  await page.key("z", "KeyZ", 90, 4); await sleep(3000);
  check("pose: ⌘Z with a card focused undoes it once", FILE.includes(head()), head());
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
