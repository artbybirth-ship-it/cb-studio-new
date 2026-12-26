// Undo after Swap: what the stage SHOWS (pixels of the head) and the saved edits, after ⌘Z and ⌘⇧Z, for a same-character and an
// other-character swap, right after OK (no other click in between).
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { launch, sleep, pickFromOther } from "./cdp.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", OUT = S + "shots/undo/", P = "909b76e9-9481-4f15-b53c-fed855234588";
mkdirSync(OUT, { recursive: true });
const failed = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`, typeof detail === "string" ? detail : JSON.stringify(detail)); if (!ok) failed.push(name); };
const obj = () => { const q = JSON.parse(readFileSync(S + "swapdata/store.json", "utf8")).projects.find((x) => x.id === P); return q.scenes.flatMap((sc) => sc.editor_data.objects).find((o) => o.type === "character"); };
const headItem = () => { const e = obj().nativePose?.Kalucopy3; if (!e) return "file"; const tl = Object.values(e.symbols)[0]; return tl.layers.find((l) => l.name === "Layer_1").frames[0].elements[0].item.split("/").pop(); };
const page = await launch({ profile: S + "chrome-undo-" + Date.now(), port: 9585 });
let headClip;
const look = async (name) => {
  await page.move(5, 5); await sleep(1200);
  const r = await page.cmd("Page.captureScreenshot", { format: "png", clip: { ...headClip, scale: 1 } });
  writeFileSync(OUT + name + ".png", Buffer.from(r.result.data, "base64"));
  return r.result.data;
};
try {
  await page.goto(`http://localhost:3100/editor/${P}`);
  if (!(await page.wait("!!document.querySelector('.cb-stage-character')", 300))) throw new Error("editor did not open");
  await sleep(10000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  headClip = { x: box[0] + box[2] * 0.2, y: box[1] - 10, width: box[2] * 0.6, height: box[3] * 0.3 };
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  if (!(await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180))) throw new Error("pose did not open");
  await sleep(5000);
  const pick = async () => { for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) return true; } return false; };
  for (const [which, sel] of [["own", ".cb-swap-own .cb-swap-card:not([aria-disabled=true])"], ["other", ".cb-swap-others .cb-swap-card:not([aria-disabled=true])"]]) {
    check(`${which}: head picked`, await pick());
    const before = await look(`${which}_0_before`), itemBefore = headItem();
    await page.clickSel(".cb-swap-on-part"); await sleep(800);
    await page.wait("document.querySelectorAll('.cb-swap-others .cb-swap-card').length>=7", 300); await sleep(1500);
    await (which === "other" ? pickFromOther(page) : page.clickSel(sel)); await sleep(400);
    await page.clickSel(".cb-swap-ok"); await sleep(3500);
    const swapped = await look(`${which}_1_swapped`), itemSwapped = headItem();
    check(`${which}: swap shows on the stage`, swapped !== before && itemSwapped !== itemBefore, [itemBefore, itemSwapped]);
    console.log("focus after OK:", await page.js("document.activeElement?.tagName+' '+(document.activeElement?.className||'')"));
    await page.key("z", "KeyZ", 90, 4); await sleep(3000);
    const undone = await look(`${which}_2_undone`);
    check(`${which}: ⌘Z right after the swap: saved head back`, headItem() === itemBefore, headItem());
    check(`${which}: ⌘Z right after the swap: the stage shows the old head`, undone === before);
    await page.key("z", "KeyZ", 90, 4 | 8); await sleep(3000);
    const redone = await look(`${which}_3_redone`);
    check(`${which}: ⌘⇧Z redoes it`, headItem() === itemSwapped && redone === swapped, headItem());
    await page.key("z", "KeyZ", 90, 4); await sleep(3000);
    check(`${which}: and ⌘Z again`, headItem() === itemBefore && (await look(`${which}_4_again`)) === before);
  }
  check("no page errors", page.errors.length === 0, page.errors.slice(0, 5));
} catch (error) { console.log("ERROR", error.message); failed.push("crash"); await page.shot(OUT + "crash.png"); }
finally { page.close(); }
console.log("FAILED:", failed.length ? failed : "none");
