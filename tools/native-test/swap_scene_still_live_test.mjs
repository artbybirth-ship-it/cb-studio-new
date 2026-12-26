// Scene swap, Without Animation: the whole character changes pose and holds its first frame (sourceStill); With Animation plays again.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { launch, sleep } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/v2/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const page = await launch({ profile: S + "chrome-still-" + Date.now(), port: 9597 });
const errors = page.errors;
let clip;
const shot = async () => (await page.cmd("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } })).result.data;
const playLook = async (name) => {
  // two looks while the scene plays: the same picture means the character holds still
  await page.move(5, 5); await sleep(400);
  await page.js("document.activeElement?.blur?.()");
  await page.cmd("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " });
  await page.cmd("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
  await sleep(700); const a = await shot(); await sleep(1300); const b = await shot();
  await page.cmd("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " });
  await page.cmd("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
  writeFileSync(OUT + name + "_a.png", Buffer.from(a, "base64")); writeFileSync(OUT + name + "_b.png", Buffer.from(b, "base64"));
  await sleep(600);
  return a === b;
};
const swapTo = async (animation) => {
  await page.click(clip.cx, clip.cy); await sleep(800);
  await page.clickSel(".cb-swap-on-box"); await sleep(800);
  await page.wait("document.querySelectorAll('.cb-swap-own .cb-swap-card').length>=10", 240); await sleep(2500);
  const title = await page.js("document.querySelectorAll('.cb-swap-own .cb-swap-card:not(.current)')[1]?.title||''");
  await page.js("document.querySelectorAll('.cb-swap-own .cb-swap-card:not(.current)')[1].click()"); await sleep(500);
  const label = animation ? "With Animation" : "Without Animation";
  await page.js(`[...document.querySelectorAll('.cb-swap-ask label')].find(l=>l.textContent.trim()===${JSON.stringify(label)}).click()`); await sleep(200);
  await page.clickSel(".cb-swap-ok"); await sleep(5000);
  return title;
};
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  clip = { x: box[0] - box[2] * 0.3, y: box[1] - 20, width: box[2] * 1.6, height: box[3] + 40, cx: box[0] + box[2] / 2, cy: box[1] + box[3] * 0.55 };
  const before = obj().actionName;
  check("before: the character plays", !(await playLook("still_0")));
  const t1 = await swapTo(false);
  const o1 = obj();
  check("Without Animation: pose swapped and held", o1.actionName !== before && o1.sourceStill === true && Number(o1.sourceOffsetMs || 0) === 0, [before, t1, o1.actionName, o1.sourceStill, o1.sourceOffsetMs]);
  check("Without Animation: holds still while the scene plays", await playLook("still_1"));
  const notice = await page.js("[...document.querySelectorAll('[role=status],.cb-notice,.notice')].map(n=>n.textContent).join(' | ')");
  console.log("notice:", notice);
  await page.cmd("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 4 });
  await page.cmd("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers: 4 });
  await sleep(3500);
  check("⌘Z: back to the old pose, playing", obj().actionName === before && !obj().sourceStill, [obj().actionName, obj().sourceStill]);
  const t2 = await swapTo(true);
  const o2 = obj();
  check("With Animation: pose swapped, plays", o2.actionName !== before && !o2.sourceStill, [t2, o2.actionName, o2.sourceStill]);
  check("With Animation: moves while the scene plays", !(await playLook("still_2")));
  check("no page errors", errors.length === 0, errors);
} catch (e) { console.log("ERROR", e.message); failed.push("crash"); }
finally { console.log(failed.length ? "FAILED: " + failed.join(", ") : "ALL PASS"); page.close(); process.exit(0); }
