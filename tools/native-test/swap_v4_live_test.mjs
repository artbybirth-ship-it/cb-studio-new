// Swap round 4 (round 6: other characters' cards show their parts above, those swap): matching cards only, unrigged characters pickable, card playback (hover + button), draggable panel, With / Without Animation.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/v2/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const headEl = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return null; const tl = Object.values(e.symbols)[0]; return tl.layers.find((l) => l.name === "Layer_1").frames[0].elements[0]; };
const page = await launch({ profile: S + "chrome-v2-" + Date.now(), port: 9591 });
const drag = async (x0, y0, x1, y1) => {
  await page.cmd("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", clickCount: 1 });
  for (let i = 1; i <= 8; i += 1) await page.cmd("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8, button: "left", buttons: 1 });
  await page.cmd("Input.dispatchMouseEvent", { type: "mouseReleased", x: x1, y: y1, button: "left", clickCount: 1 }); await sleep(300);
};
const cards = (sec) => page.js(`[...document.querySelectorAll('${sec} .cb-swap-card')].map(c=>({t:c.title,off:c.getAttribute('aria-disabled')==='true',note:c.querySelector('.cb-swap-card-note')?.textContent||'',play:!!c.querySelector('.cb-swap-card-playbutton')}))`);
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(4000);
  for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) break; }
  const t0 = Date.now();
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  const done = await page.wait("document.querySelector('.cb-swap-panel') && !document.querySelector('.cb-swap-card-wait') && document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 400);
  console.log("panel filled in", ((Date.now() - t0) / 1000).toFixed(1), "s", done);
  await sleep(1500);
  const own = await cards(".cb-swap-own"), others = await cards(".cb-swap-others");
  console.log("own:", JSON.stringify(own)); console.log("others:", JSON.stringify(others));
  await page.shot(OUT + "head_panel.png");
  for (const name of ["Dhruv", "Sharma ji"]) { const c = others.find((x) => x.t.startsWith(name)); check(`${name} card can be picked`, c && !c.off, c); }
  check("every own part card has a play button", own.filter((c) => !c.note).every((c) => c.play));
  check("other characters' cards have none (round 6)", others.every((c) => !c.play));
  // hover plays
  const firstPick = await page.js("(()=>{const c=[...document.querySelectorAll('.cb-swap-own .cb-swap-card')].find(c=>c.getAttribute('aria-disabled')!=='true');const r=c.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
  await page.move(firstPick[0], firstPick[1]); await sleep(900);
  const playing = await page.js("!!document.querySelector('.cb-swap-own .cb-swap-card-play.on')");
  const px1 = await page.js("(()=>{const c=document.querySelector('.cb-swap-own .cb-swap-card-play.on');return c?c.toDataURL().length:0})()");
  check("hover plays the card", playing && px1 > 2000, px1);
  await page.move(5, 5); await sleep(500);
  check("leaving stops it", !(await page.js("!!document.querySelector('.cb-swap-own .cb-swap-card-play.on')")));
  await page.clickSel(".cb-swap-own .cb-swap-card-playbutton"); await page.move(5, 5); await sleep(600);
  check("play button keeps playing", await page.js("!!document.querySelector('.cb-swap-own .cb-swap-card-play.on')"));
  await page.clickSel(".cb-swap-own .cb-swap-card-playbutton.on"); await page.move(5, 5); await sleep(400);
  check("play button again stops", !(await page.js("!!document.querySelector('.cb-swap-own .cb-swap-card-play.on')")));
  // drag
  const r0 = await page.js("(()=>{const r=document.querySelector('.cb-swap-panel').getBoundingClientRect();return [r.left,r.top]})()");
  const div = await page.js("(()=>{const r=document.querySelector('.cb-swap-divider i').getBoundingClientRect();return [r.left+r.width/2,r.top]})()");
  await drag(div[0], div[1], div[0] - 150, div[1] - 60); await sleep(300);
  const r1 = await page.js("(()=>{const r=document.querySelector('.cb-swap-panel').getBoundingClientRect();return [r.left,r.top]})()");
  check("panel drags by its divider line", Math.abs(r1[0] - r0[0] + 150) < 3 && Math.abs(r1[1] - r0[1] + 60) < 3, [r0, r1]);
  const top = await page.js("(()=>{const r=document.querySelector('.cb-swap-top').getBoundingClientRect();return [r.right-6,r.top+r.height/2]})()");
  await drag(top[0], top[1], top[0] + 100, top[1] + 20);
  const r2 = await page.js("(()=>{const r=document.querySelector('.cb-swap-panel').getBoundingClientRect();return [r.left,r.top]})()");
  check("and by its top strip", Math.abs(r2[0] - r1[0] - 100) < 3, [r1, r2]);
  // ask: Without Animation, from Dhruv
  const dh = others.findIndex((x) => x.t.startsWith("Dhruv"));
  await page.clickSel(".cb-swap-others .cb-swap-card", dh);
  await page.wait("document.querySelector('.cb-swap-own')?.dataset.browsing && document.querySelector('.cb-swap-own .cb-swap-card:not([aria-disabled=true])') && !document.querySelector('.cb-swap-own .cb-swap-card-wait')", 300); await sleep(800);
  await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])"); await sleep(500);
  const ask = await page.js("(()=>{const a=document.querySelector('.cb-swap-ask');return a&&{title:a.querySelector('.cb-swap-ask-title').textContent,p:a.querySelector('p').textContent,opts:[...a.querySelectorAll('label')].map(l=>l.textContent.trim()+(l.classList.contains('on')?'*':'')),btn:[...a.querySelectorAll('.cb-swap-ask-buttons button')].map(b=>b.textContent)}})()");
  check("popup as designed", JSON.stringify(ask) === JSON.stringify({ title: "Swap", p: "Current selection will Swap:", opts: ["With Animation*", "Without Animation"], btn: ["Cancel", "OK"] }), ask);
  await page.shot(OUT + "ask.png");
  await page.clickSel(".cb-swap-ask-options label", 1); await sleep(200);
  await page.clickSel(".cb-swap-ok"); await sleep(4000);
  let el = headEl();
  check("Without Animation: Dhruv's part held still (graphic, single frame)", el && /Dhruv|Pasted/.test(el.item) && el.symbolType === "graphic" && el.loop === "single frame", el && [el.item, el.symbolType, el.loop]);
  await page.shot(OUT + "after_dhruv.png");
  check("choice remembered", (await page.js("localStorage.getItem('cb-swap-with-animation')")) === "0");
  await page.key("z", "KeyZ", 90, 4); await sleep(2500);
  // With Animation from own poses
  await page.clickSel(".cb-swap-on-part"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-own .cb-swap-card').length>=2", 200); await sleep(1000);
  const r3 = await page.js("(()=>{const r=document.querySelector('.cb-swap-panel').getBoundingClientRect();return [r.left,r.top]})()");
  check("panel opens again where it was left", Math.abs(r3[0] - r2[0]) < 3 && Math.abs(r3[1] - r2[1]) < 3, [r2, r3]);
  await page.clickSel(".cb-swap-own .cb-swap-card:not(.current):not(.off)"); await sleep(400);
  check("popup opens on the remembered choice", await page.js("document.querySelectorAll('.cb-swap-ask-options label')[1].classList.contains('on')"));
  await page.clickSel(".cb-swap-ask-options label", 0); await page.clickSel(".cb-swap-ok"); await sleep(3500);
  el = headEl();
  check("With Animation: its own way of playing", el && el.loop !== "single frame" || el?.symbolType !== "graphic", el && [el.item, el.symbolType, el.loop]);
  await page.key("z", "KeyZ", 90, 4); await sleep(2500);
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 3));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); console.log(failed.length ? `FAILED: ${failed.join(", ")}` : "ALL PASS"); process.exit(0); }
