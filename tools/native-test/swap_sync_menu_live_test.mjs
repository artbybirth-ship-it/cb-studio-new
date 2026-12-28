// Synchronize Symbols (timeline right-click) on a part swapped in without Auto synchronize; a matched part after a reload.
// node swap_sync_menu_live_test.mjs <scratch folder> <project id> [port]   (scratch server on port 3100)
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = process.argv[2] + "/", P = process.argv[3], PORT = Number(process.argv[4] || 9584), OUT = S + "shots/menu/"; mkdirSync(OUT, { recursive: true });
const failed = [], check = (n, ok, d = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${n}`, JSON.stringify(d)?.slice(0, 500)); if (!ok) failed.push(n); };
const pose = () => Object.values(JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P).scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character")?.nativePose || {})[0];
const starts = () => Object.values(pose().symbols).flatMap((s) => s.layers).find((l) => l.frames.some((k) => k.elements.some((e) => e.swapLinked !== undefined))).frames.map((k) => [k.i, k.elements.find((e) => e.swapLinked !== undefined)?.first]);
const page = await launch({ port: PORT, profile: S + "chrome-" + PORT });
const picked = async () => { for (const fy of [0.1, 0.14, 0.18, 0.07]) { await page.click(box[0] + box[2] / 2, box[1] + box[3] * fy); await sleep(600); if (await page.count(".cb-swap-on-part")) return true; } return false; };
let box;
try {
  await page.goto(`http://localhost:3100/editor/${P}`); await page.wait("!!document.querySelector('.cb-stage-character')", 100); await sleep(7000);
  box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  if (!(await page.count("[data-testid=native-editor]"))) { await page.click(box[0] + box[2] / 2, box[1] + box[3] * 0.55); await sleep(500); await page.click(box[0] + box[2] / 2, box[1] + box[3] * 0.55, 2); await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 60); await sleep(4000); }
  check("part picked", await picked());
  await page.clickSel(".cb-swap-on-part"); await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=6", 100); await sleep(800);
  await page.clickSel(".cb-swap-others .cb-swap-card", 0); await page.wait("!!document.querySelector('.cb-swap-own[data-browsing] .cb-swap-card:not([aria-disabled=true])')", 60); await sleep(1000);
  await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])"); await sleep(400);
  const clip = await page.js("(()=>{const r=document.querySelector('.cb-swap-ask').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height,scale:4}})()");
  const big = await page.cmd("Page.captureScreenshot", { format: "png", clip }); writeFileSync(OUT + "ask_big.png", Buffer.from(big.result.data, "base64")); console.log("dialog", clip);
  if (await page.js("document.querySelectorAll('.cb-swap-ask .tick input')[0].checked")) await page.clickSel(".cb-swap-ask .tick", 0);
  if (!(await page.js("document.querySelectorAll('.cb-swap-ask .tick input')[1].checked"))) await page.clickSel(".cb-swap-ask .tick", 1);
  await page.clickSel(".cb-swap-ok"); await sleep(3500);
  const before = starts(); check("without Auto synchronize each keyframe starts it again", before.every(([, f]) => f === before[0][1]), before.slice(0, 6));
  // Right-click on the picked layer's second keyframe
  const row = await page.js("(()=>{const s=document.querySelector('.cb-timeline-tracks');const r=s.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const label = await page.js("(()=>{const e=[...document.querySelectorAll('*')].find(x=>/^(eyes|Head)\\b/.test(x.textContent.trim())&&!x.children.length&&x.getBoundingClientRect().top>780);const r=e?.getBoundingClientRect();return r&&[r.top+r.height/2,e.textContent]})()"); console.log("row", row, label);
  for (const type of ["mousePressed", "mouseReleased"]) await page.cmd("Input.dispatchMouseEvent", { type, x: 420, y: label[0], button: "right", clickCount: 1 });
  await sleep(500); await page.shot(OUT + "menu.png");
  await page.js("[...document.querySelectorAll('.cb-frame-menu button')].find(b=>b.textContent==='Synchronize Symbols')?.click()"); await sleep(3000);
  const after = starts(), note = await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.note");
  check("Synchronize Symbols puts the keyframe in step", /^Symbols synchronized/.test(note) && JSON.stringify(after) !== JSON.stringify(before), [note, after.slice(0, 6)]);
  await page.shot(OUT + "before_reload.png");
  await page.key("z", "KeyZ", 90, 4); await sleep(2500); check("⌘Z undoes only that", JSON.stringify(starts()) === JSON.stringify(before) && JSON.stringify(pose()).includes("Matched "));
  await page.goto("about:blank"); await sleep(300); await page.goto(`http://localhost:3100/editor/${P}`); await page.wait("!!document.querySelector('.cb-stage-character')", 60); await sleep(7000);
  await page.shot(OUT + "after_reload.png");
  check("no page errors", !page.errors.length, page.errors.slice(0, 3));
} catch (e) { console.log("ERROR", e.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
