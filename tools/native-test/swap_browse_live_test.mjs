// Swap round 6: a card of "From other Characters" does not play and does not swap; clicked, it fills the upper section with that
// character's matching parts (pose editor) or poses (scene), which then swap. Back arrow / Esc goes back to the own ones, then closes.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/v6/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const headEl = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return null; const tl = Object.values(e.symbols)[0]; return tl.layers.find((l) => l.name === "Layer_1").frames[0].elements[0]; };
const page = await launch({ profile: S + "chrome-v6-" + Date.now(), port: 9593 });
const cards = (sec) => page.js(`[...document.querySelectorAll('${sec} .cb-swap-card')].map(c=>({t:c.title,off:c.getAttribute('aria-disabled')==='true',cur:c.classList.contains('current'),pressed:c.getAttribute('aria-pressed'),note:c.querySelector('.cb-swap-card-note')?.textContent||'',play:!!c.querySelector('.cb-swap-card-playbutton')}))`);
const esc = async () => { await page.cmd("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await page.cmd("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500); };
const centreOf = (sel, i = 0) => page.js(`(()=>{const c=document.querySelectorAll(${JSON.stringify(sel)})[${i}];const r=c.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;

  // ---- scene: whole character
  await page.click(cx, cy); await sleep(800);
  await page.clickSel(".cb-swap-on-box"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7 && document.querySelectorAll('.cb-swap-own .cb-swap-card').length>=10", 300); await sleep(2000);
  let others = await cards(".cb-swap-others");
  const ownTitles = (await cards(".cb-swap-own")).map((c) => c.t);
  check("scene: other characters' cards have no play button", others.every((c) => !c.play), others.length);
  const beforeAction = obj().actionName;
  let dh = others.findIndex((x) => x.t.startsWith("Dhruv"));
  await page.clickSel(".cb-swap-others .cb-swap-card", dh); await sleep(800);
  check("scene: clicking Dhruv does not ask or swap", !(await page.count(".cb-swap-ask")) && obj().actionName === beforeAction);
  await page.wait("document.querySelector('.cb-swap-own .cb-swap-card')?.title.includes('Dhruv')", 60); await sleep(1500);
  let upper = await cards(".cb-swap-own");
  check("scene: upper section shows Dhruv's poses", upper.length >= 10 && upper.every((c) => / — Dhruv$/.test(c.t)), upper.map((c) => c.t).slice(0, 3));
  others = await cards(".cb-swap-others");
  check("scene: Dhruv's card is framed", others[dh].cur && others[dh].pressed === "true", others[dh]);
  await page.shot(OUT + "scene_browse.png");
  await page.clickSel(".cb-swap-back"); await sleep(500);
  check("scene: back arrow shows the own poses again, panel open", await page.count(".cb-swap-panel") && JSON.stringify((await cards(".cb-swap-own")).map((c) => c.t)) === JSON.stringify(ownTitles));
  await page.clickSel(".cb-swap-others .cb-swap-card", dh); await sleep(1500);
  await page.js("document.querySelectorAll('.cb-swap-own .cb-swap-card')[1].click()"); await sleep(500);
  check("scene: a Dhruv pose card asks", await page.count(".cb-swap-ask"));
  await page.clickSel(".cb-swap-ask-options label", 0); await page.clickSel(".cb-swap-ok"); await sleep(5000);
  check("scene: swapped to a Dhruv pose", obj().characterId !== "html5:upload-2748c474-kallu-character" && /dhruv/i.test(obj().characterId), [obj().characterId, obj().actionName]);
  await page.key("z", "KeyZ", 90, 4); await sleep(3500);
  check("scene: ⌘Z back to Kallu", obj().actionName === beforeAction, obj().actionName);

  // ---- inside the pose: the head
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(4000);
  for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) break; }
  const headBefore = headEl()?.item;
  const t0 = Date.now();
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.wait("document.querySelector('.cb-swap-panel') && !document.querySelector('.cb-swap-card-wait') && document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 400);
  console.log("panel filled in", ((Date.now() - t0) / 1000).toFixed(1), "s");
  await sleep(1500);
  const own = await cards(".cb-swap-own");
  others = await cards(".cb-swap-others");
  console.log("others:", JSON.stringify(others.map((c) => [c.t, c.off, c.note])));
  check("pose: own cards still have play buttons", own.filter((c) => !c.note).every((c) => c.play), own.length);
  check("pose: other characters' cards have no play button", others.every((c) => !c.play));
  dh = others.findIndex((x) => x.t.startsWith("Dhruv"));
  check("pose: Dhruv can be clicked", dh >= 0 && !others[dh].off, others[dh]);
  const [hx, hy] = await centreOf(".cb-swap-others .cb-swap-card", dh);
  await page.move(hx, hy); await sleep(900);
  check("pose: hovering another character plays nothing", !(await page.count(".cb-swap-others .cb-swap-card-play.on")));
  const t1 = Date.now();
  await page.click(hx, hy); await sleep(600);
  check("pose: clicking Dhruv does not ask or swap", !(await page.count(".cb-swap-ask")) && headEl()?.item === headBefore);
  await page.wait("document.querySelector('.cb-swap-own')?.dataset.browsing && !document.querySelector('.cb-swap-own .cb-swap-empty') && document.querySelectorAll('.cb-swap-own .cb-swap-card').length>=3 && !document.querySelector('.cb-swap-card-wait')", 300);
  await sleep(4000);
  upper = await cards(".cb-swap-own");
  console.log("Dhruv's parts shown in", ((Date.now() - t1) / 1000).toFixed(1), "s:", JSON.stringify(upper.map((c) => c.t)));
  check("pose: upper section shows Dhruv's heads, each with a play button", upper.length >= 3 && upper.every((c) => / — Dhruv$/.test(c.t) && c.play), upper.length);
  check("pose: Dhruv's card is framed", (await cards(".cb-swap-others"))[dh].cur);
  await page.shot(OUT + "pose_browse.png");
  await esc();
  check("pose: Esc goes back to Kallu's own heads, panel open", await page.count(".cb-swap-panel") && (await cards(".cb-swap-own")).every((c) => !/ — Dhruv$/.test(c.t)));
  await page.click(hx, hy); await sleep(2500);
  await page.wait("document.querySelectorAll('.cb-swap-own .cb-swap-card').length>=3 && document.querySelector('.cb-swap-own .cb-swap-card').title.includes('Dhruv')", 120);
  await page.js("document.querySelectorAll('.cb-swap-own .cb-swap-card')[2].click()"); await sleep(500);
  check("pose: a Dhruv head card asks", await page.count(".cb-swap-ask"));
  await page.clickSel(".cb-swap-ask-options label", 0); await page.clickSel(".cb-swap-ok"); await sleep(4000);
  const swapped = headEl()?.item;
  check("pose: head swapped for Dhruv's", swapped && swapped !== headBefore, [headBefore, swapped]);
  await page.shot(OUT + "pose_after.png");
  await page.key("z", "KeyZ", 90, 4); await sleep(2500);
  check("pose: ⌘Z puts Kallu's head back", headEl()?.item === headBefore, headEl()?.item);
  await page.clickSel(".cb-swap-on-part"); await sleep(1500);
  await page.click(hx, hy); await sleep(800);
  await esc(); await esc();
  check("pose: Esc twice closes the panel", !(await page.count(".cb-swap-panel")));
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 3));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); console.log(failed.length ? `FAILED: ${failed.join(", ")}` : "ALL PASS"); process.exit(0); }
