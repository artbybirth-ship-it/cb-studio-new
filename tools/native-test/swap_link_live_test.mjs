// Swap's link: a swapped head moved once is moved on every keyframe of its layer (also from inside a tween); the chain unlinks; heads line up by the chin.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/link/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
/** The head layer's keyframes: [start frame, item, x, y, linked]. */
const keys = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return []; const tl = Object.values(e.symbols)[0]; return tl.layers.find((l) => l.name === "Layer_1").frames.map((k) => { const el = k.elements[0]; return el ? [k.i, el.item.split("/").pop(), +el.m[4].toFixed(2), +el.m[5].toFixed(2), el.swapLinked] : [k.i]; }); };
const page = await launch({ profile: S + "chrome-link-" + Date.now(), port: 9584 });
const SHIFT = 8;
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(5000);
  for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) break; }
  check("head picked, Swap button there, no chain yet (not swapped)", (await page.count(".cb-swap-on-part")) === 1 && (await page.count(".cb-swap-link")) === 0);
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(2000);
  await page.clickSel(".cb-swap-others .cb-swap-card:not([aria-disabled=true])"); await sleep(400);
  if (await page.count(".cb-swap-ok")) await page.clickSel(".cb-swap-ok");
  await sleep(4000); await page.move(5, 5); await sleep(800);
  await page.shot(OUT + "1_swapped_chin.png");
  const k0 = keys(); console.log("after swap", JSON.stringify(k0));
  check("swapped on every keyframe, all linked", k0.length > 2 && k0.filter((k) => k.length > 1).every((k, _, all) => k[1] === all[0][1] && k[1] !== "Symbol 51 copy 3" && k[4] === true), k0.length);
  check("chain shows, linked (blue)", (await page.count(".cb-swap-link.on")) === 1);
  // nudge down 3 × Shift (10 each) on frame 1
  for (let i = 0; i < 3; i += 1) await page.key("ArrowDown", "ArrowDown", 40, SHIFT);
  await sleep(3000);
  const k1 = keys(); console.log("after nudge", JSON.stringify(k1));
  const dy = k1.map((k, i) => (k.length > 1 ? +(k[3] - k0[i][3]).toFixed(2) : null)).filter((v) => v != null);
  check("one nudge on frame 1 moved every keyframe by the same amount", k1.length === k0.length && dy.every((v) => Math.abs(v - dy[0]) < 0.01) && Math.abs(dy[0]) > 1, dy);
  check("x untouched", k1.every((k, i) => k.length < 2 || Math.abs(k[2] - k0[i][2]) < 0.01));
  await page.shot(OUT + "2_nudged.png");
  // inside a tween: step to frame 6 and nudge right
  for (let i = 0; i < 5; i += 1) await page.key(".", "Period", 190);
  await sleep(800);
  const picked = await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.picked");
  console.log("picked at frame 6", picked);
  for (let i = 0; i < 2; i += 1) await page.key("ArrowRight", "ArrowRight", 39, SHIFT);
  await sleep(3000);
  const k2 = keys(); console.log("after nudge inside tween", JSON.stringify(k2));
  check("no keyframe added inside the tween", k2.length === k1.length, [k1.length, k2.length]);
  const dx = k2.map((k, i) => (k.length > 1 ? +(k[2] - k1[i][2]).toFixed(2) : null)).filter((v) => v != null);
  check("the move inside the tween went to every keyframe", dx.length > 1 && dx.every((v) => Math.abs(v - dx[0]) < 0.01) && Math.abs(dx[0]) > 1, dx);
  // ⌘Z takes the whole move back
  await page.key("z", "KeyZ", 90, 4); await sleep(2500); await page.key("z", "KeyZ", 90, 4); await sleep(3000);
  check("⌘Z (once per nudge) undoes each move on all keyframes at once", JSON.stringify(keys()) === JSON.stringify(k1));
  // unlink, nudge: only one keyframe changes
  await page.clickSel(".cb-swap-link"); await sleep(2500);
  check("chain off (grey)", (await page.count(".cb-swap-link.on")) === 0 && (await page.count(".cb-swap-link")) === 1);
  const k3 = keys();
  check("unlinked mark saved", k3.filter((k) => k.length > 1).every((k) => k[4] === false));
  for (let i = 0; i < 5; i += 1) await page.key(",", "Comma", 188);
  await sleep(600);
  await page.key("ArrowLeft", "ArrowLeft", 37, SHIFT); await sleep(3000);
  const k4 = keys();
  const changed = k4.filter((k, i) => k.length > 1 && (k[2] !== k3[i][2] || k[3] !== k3[i][3])).length;
  check("unlinked: a nudge changes only the keyframe it is on", changed === 1, changed);
  await page.shot(OUT + "3_unlinked.png");
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
