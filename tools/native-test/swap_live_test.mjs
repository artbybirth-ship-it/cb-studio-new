// Swap (Swap.svg): whole-character swap on the scene, and part swap inside a pose. Scratch data, port 3100.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/swap/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const page = await launch({ profile: S + "chrome-swap-" + Date.now() });
const META = 4;
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  console.log("character box", box);
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  await page.click(cx, cy); await sleep(1000);
  await page.shot(OUT + "1_scene_picked.png");
  check("scene: Swap button beside the picked character", (await page.count(".cb-swap-on-box")) === 1);
  if (await page.count(".cb-swap-on-box")) {
    await page.clickSel(".cb-swap-on-box"); await sleep(800);
    check("scene: panel opens", (await page.count(".cb-swap-panel")) === 1);
    await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 240); await sleep(4000);
    const own = await page.count(".cb-swap-own .cb-swap-card"), oth = await page.count(".cb-swap-others .cb-swap-card");
    check("scene: 14 own poses, one in use", own === 14 && (await page.count(".cb-swap-own .cb-swap-card.current")) === 1, String(own));
    check("scene: one card per other character (7)", oth === 7, String(oth));
    console.log("scene others", await page.js("[...document.querySelectorAll('.cb-swap-others .cb-swap-card')].map(c=>c.title)"));
    await page.shot(OUT + "2_scene_panel.png");
    await page.clickSel(".cb-swap-search input"); await page.type("kalli");
    check("search filters (4 Kalli poses)", (await page.count(".cb-swap-own .cb-swap-card")) === 4, String(await page.count(".cb-swap-own .cb-swap-card")));
    await page.js("(()=>{const i=document.querySelector('.cb-swap-search input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'');i.dispatchEvent(new Event('input',{bubbles:true}))})()"); await sleep(300);
    await page.clickSel(".cb-swap-own .cb-swap-card:not(.current)", 2); await sleep(400);
    check("scene: question shows", (await page.count(".cb-swap-ask")) === 1);
    await page.shot(OUT + "3_scene_ask.png");
    await page.clickSel(".cb-swap-cancel"); await sleep(300);
    check("Cancel keeps the panel, no change", (await page.count(".cb-swap-ask")) === 0 && (await page.count(".cb-swap-panel")) === 1);
    const before = obj().actionName;
    await page.clickSel(".cb-swap-own .cb-swap-card:not(.current)", 2); await sleep(300);
    await page.clickSel(".cb-swap-ok"); await sleep(4000);
    const after = obj();
    check("scene: pose swapped, place kept", after.actionName !== before && after.x === 700 && after.y === 560, [before, after.actionName, after.x, after.y]);
    await page.move(5, 5); await sleep(2500); await page.shot(OUT + "4_scene_swapped.png");
    await page.key("z", "KeyZ", 90, META); await sleep(3000);
    check("scene: ⌘Z undoes it", obj().actionName === before, obj().actionName);
  }
  // inside the pose
  await page.click(cx, cy); await sleep(600);
  await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(5000);
  await page.shot(OUT + "5_inside.png");
  let found = false;
  for (const fy of [0.1, 0.14, 0.18, 0.07, 0.22, 0.26]) {
    await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800);
    if (await page.count(".cb-swap-on-part")) { found = true; break; }
  }
  await page.shot(OUT + "6_part_picked.png");
  console.log("picked", await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.picked"));
  check("pose: Swap button beside the picked part", found);
  if (found) {
    await page.clickSel(".cb-swap-on-part"); await sleep(800);
    check("pose: panel opens", (await page.count(".cb-swap-panel")) === 1);
    await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(3000);
    const own = await page.js("[...document.querySelectorAll('.cb-swap-own .cb-swap-card')].map(c=>c.title)");
    const oth = await page.js("[...document.querySelectorAll('.cb-swap-others .cb-swap-card')].map(c=>c.title+' | '+(c.querySelector('em')?.textContent||''))");
    console.log("own", own); console.log("others", oth);
    check("pose: own parts listed, one in use", own.length >= 2 && (await page.count(".cb-swap-own .cb-swap-card.current")) === 1);
    check("pose: Kallu Copy shows its same head as In use, the other characters can be picked", oth.some((t) => t.includes("Kallu Copy") && t.endsWith("In use")) && oth.filter((t) => t.endsWith(" | ")).length >= 4, oth);
    await page.shot(OUT + "7_pose_panel.png");
    await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])"); await sleep(400);
    await page.shot(OUT + "8_pose_ask.png");
    await page.clickSel(".cb-swap-ok"); await sleep(4000);
    let note = await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.note");
    check("pose: swapped", Boolean(note) && note.startsWith("Swapped"), note);
    await page.move(5, 5); await sleep(1000); await page.shot(OUT + "9_pose_swapped.png");
    check("pose: saved on the character", Boolean(obj().nativePose));
    // from the other character
    await page.clickSel(".cb-swap-on-part"); await sleep(800);
    await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(2000);
    const otherTitle = await page.js("document.querySelector('.cb-swap-others .cb-swap-card:not([aria-disabled=true])')?.title||''"); console.log("swapping in", otherTitle);
    await page.clickSel(".cb-swap-others .cb-swap-card:not([aria-disabled=true])"); await sleep(400);
    await page.clickSel(".cb-swap-ok"); await sleep(4000);
    note = await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.note");
    check("pose: swapped from another character", Boolean(note) && note.includes(otherTitle.split(" — ")[0]), note);
    await page.move(5, 5); await sleep(1000); await page.shot(OUT + "10_pose_from_other.png");
    await page.clickSel(".cb-swap-on-part"); await sleep(800);
    check("no ask-again line (the popup always asks now)", (await page.count(".cb-swap-ask-again")) === 0);
    await page.clickSel(".cb-swap-back"); await sleep(400);
    check("back arrow closes", (await page.count(".cb-swap-panel")) === 0);
    const at = await page.js("(()=>{const r=document.querySelector('.cb-timeline-tracks').getBoundingClientRect();return [r.left+r.width*0.6,r.bottom-5]})()");
    await page.click(at[0], at[1]); await sleep(800);
    check("empty timeline click lets the part go", (await page.count(".cb-swap-on-part")) === 0 && !(await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.picked")));
    await page.shot(OUT + "11_let_go.png");
    await page.key("z", "KeyZ", 90, META); await sleep(2500); await page.key("z", "KeyZ", 90, META); await sleep(2500);
    const head = () => { const e = obj().nativePose?.Kalucopy3; return e ? Object.values(e.symbols)[0].layers.find((l) => l.name === "Layer_1").frames[0].elements[0].item : "file"; };
    check("⌘Z twice: the head is the file's again", ["file", "Duplicate Items Folder/Symbol 51 copy 3"].includes(head()), head());
  }
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
