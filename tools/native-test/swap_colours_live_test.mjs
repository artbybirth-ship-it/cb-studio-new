// Swap updated.svg: the question's two ticks, Match color against main, Auto synchronize, and Synchronize Symbols on the timeline.
// node swap_colours_live_test.mjs <scratch folder (swapdata/ in it)> <project id>   [port] [characters, by number: 0,1]  (a scratch server on port 3100)
// The first run on a new Chrome profile measures every part (minutes); runs side by side need a project, a port and a profile of their own.
import { readFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = process.argv[2] + "/", P = process.argv[3], PORT = Number(process.argv[4] || 9581), ONLY = process.argv[5]?.split(",").map(Number), OUT = `${S}shots/${PORT}/`; mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const saved = () => JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P).scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character")?.nativePose;
const page = await launch({ port: PORT, profile: S + "chrome-" + PORT });
const note = () => page.js("document.querySelector('[data-testid=native-editor]')?.dataset.note");
const labels = () => page.js("[...document.querySelectorAll('.cb-swap-others .cb-swap-card')].map(c=>c.title+'|'+(c.getAttribute('aria-disabled')||''))");
try {
  // (Nothing remembered from the run before: the open pose, the ticks.)
  await page.goto("http://localhost:3100/favicon.ico"); await sleep(500); await page.js("localStorage.clear();sessionStorage.clear()");
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  // A project opens where it was left: out to the scene first when that was inside the pose.
  if (await page.count("[data-testid=native-editor]")) { await page.js("[...document.querySelectorAll('button,a,span')].find(e=>e.textContent.trim()==='Scene 1'&&!e.children.length)?.click()"); await sleep(3000); await page.click(130, 700); }
  const b = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = b[0] + b[2] / 2, cy = b[1] + b[3] * 0.55;
  await page.click(cx, cy); await sleep(1000);
  // The whole character on the scene: no ticks
  await page.clickSel(".cb-swap-on-box"); await page.wait("document.querySelectorAll('.cb-swap-own .cb-swap-card').length>1", 60); await sleep(1500);
  await page.clickSel(".cb-swap-own .cb-swap-card:not(.current)"); await sleep(400);
  check("scene: only With / Without Animation", (await page.count(".cb-swap-ask")) === 1 && (await page.count(".cb-swap-ask .tick")) === 0);
  await page.clickSel(".cb-swap-cancel"); await page.clickSel(".cb-swap-back"); await sleep(500);
  await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(5000);
  let found = false;
  for (const fy of [0.1, 0.14, 0.18, 0.07, 0.22]) { await page.click(b[0] + b[2] * 0.5, b[1] + b[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) { found = true; break; } }
  if (!found) throw new Error("no part picked");
  console.log("picked", await page.js("document.querySelector('[data-testid=native-editor]')?.dataset.picked"));
  await page.shot(OUT + "0_before.png");
  const others = async () => { await page.clickSel(".cb-swap-on-part"); await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=6", 400); await sleep(1000); return labels(); };
  let list = await others(); console.log(list);
  let first = true;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].endsWith("|true") || (ONLY && !ONLY.includes(i))) continue;
    const name = list[i].split(":")[0].replace(/\W+/g, "_");
    for (const colours of [false, true]) {
      if (!(await page.count(".cb-swap-panel"))) await others();
      await page.clickSel(".cb-swap-others .cb-swap-card", i);
      await page.wait("!!document.querySelector('.cb-swap-own')?.dataset.browsing && !!document.querySelector('.cb-swap-own .cb-swap-card:not([aria-disabled=true])')", 300); await sleep(1500);
      await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])"); await sleep(400);
      if (first) {
        first = false;
        const ticks = () => page.js("[...document.querySelectorAll('.cb-swap-ask .tick input')].map(i=>[i.checked,i.disabled])");
        check("both ticked at first", JSON.stringify(await ticks()) === "[[true,false],[true,false]]", await ticks());
        await page.shot(OUT + "ask.png");
        await page.clickSel(".cb-swap-ask-options label", 1); await sleep(200);
        check("Without Animation: Auto synchronize greyed out", JSON.stringify(await ticks()) === "[[false,true],[true,false]]", await ticks());
        await page.shot(OUT + "ask_without.png");
        await page.clickSel(".cb-swap-ask-options label", 0); await sleep(200);
        check("With Animation again: ticked again", JSON.stringify(await ticks()) === "[[true,false],[true,false]]", await ticks());
      }
      if ((await page.js("document.querySelectorAll('.cb-swap-ask .tick input')[1].checked")) !== colours) await page.clickSel(".cb-swap-ask .tick", 1);
      const t = Date.now(); await page.clickSel(".cb-swap-ok"); await page.wait("(document.querySelector('[data-testid=native-editor]')?.dataset.note||'').match(/^(Swapped|Could)/)!=null", 60);
      const said = await note(); await sleep(2500);
      check(`${name} ${colours ? "matched" : "own colours"}`, said.startsWith("Swapped") && said.includes("in the colours") === colours, `${said} ${Date.now() - t - 2500} ms`);
      await page.move(5, 5); await sleep(500); await page.shot(`${OUT}${name}_${colours ? "matched" : "own"}.png`);
      if (colours && !globalThis.kept) {
        globalThis.kept = true;
        const pose = Object.values(saved())[0], text = JSON.stringify(pose);
        check("saved with the pose", text.includes("Matched "), Object.keys(pose));
        const runs = Object.values(pose.symbols).flatMap((s) => s.layers).filter((l) => l.frames.some((k) => k.elements.some((e) => e.swapLinked !== undefined))).map((l) => l.frames.map((k) => { const e = k.elements.find((x) => x.swapLinked !== undefined); return e && [k.i, k.d, e.symbolType, e.loop, e.first, e.carried]; }));
        console.log("keyframes", JSON.stringify(runs));
        const steady = runs.every((r) => r.every((k, n) => !n || !k || !r[n - 1] || k[3] === "single frame" || k[1] === undefined || (k[2] === "graphic" ? k[4] === r[n - 1][4] + r[n - 1][1] : (k[5] || 0) === (r[n - 1][5] || 0) + r[n - 1][1])));
        check("synchronized across the keyframes", steady);
      }
      await page.key("z", "KeyZ", 90, 4); await sleep(1500);
    }
  }
  await page.shot(OUT + "z_undone.png");
  // The timeline's right-click menu
  if (await page.count(".cb-swap-panel")) { await page.key("Escape", "Escape", 27); await page.key("Escape", "Escape", 27); }
  const at = await page.js("(()=>{const r=document.querySelector('.cb-timeline-tracks').getBoundingClientRect();return [r.left+r.width*0.4,r.top+40]})()");
  for (const type of ["mousePressed", "mouseReleased"]) await page.cmd("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "right", clickCount: 1 });
  await sleep(600);
  const items = await page.js("[...document.querySelectorAll('.cb-frame-menu button')].map(b=>b.textContent)");
  check("Synchronize Symbols right under Reverse Frames", items?.indexOf("Synchronize Symbols") === items?.indexOf("Reverse Frames") + 1 && items.includes("Reverse Frames"), items);
  await page.shot(OUT + "menu.png");
  await page.js("[...document.querySelectorAll('.cb-frame-menu button')].find(b=>b.textContent==='Synchronize Symbols')?.click()"); await sleep(600);
  check("it answers", /synchronize/i.test(await note()), await note());
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
