// cold: Swap right away; then (new fresh profile) cold with the warm-up done; then reload (measures kept)
import { launch, sleep } from "./cdp_electron.mjs";
const S = "/private/tmp/claude-501/s/409846782043/scratchpad/", P = "909b76e9-9481-4f15-b53c-fed855234588";
const open = async (page, waitWarm, first = false) => {
  // the desktop shell's own first load must finish (a navigation in the middle of it fails its start)
  if (!first) await page.goto(`http://localhost:3100/editor/${P}`);
  await page.wait("!!document.querySelector('.cb-stage-character')", 300); await sleep(8000);
  const box = await page.js("(()=>{const r=document.querySelector('.cb-stage-character').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()");
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] * 0.55;
  await page.click(cx, cy); await sleep(600); await page.click(cx, cy, 2);
  await page.wait("!!document.querySelector('[data-testid=native-editor] [data-testid=stage]')", 180); await sleep(4000);
  for (const fy of [0.1, 0.14, 0.07]) { await page.click(box[0] + box[2] * 0.5, box[1] + box[3] * fy); await sleep(800); if (await page.count(".cb-swap-on-part")) break; }
  if (waitWarm) { const t = Date.now(); await page.wait("(globalThis.__warmed||0) >= 93", 300); console.log("  warm-up finished", ((Date.now() - t) / 1000).toFixed(1) + "s after the head was picked; poses", await page.js("globalThis.__warmed")); }
  await page.js("globalThis.__perf = {}");
  const t0 = Date.now();
  await page.clickSel(".cb-swap-on-part");
  await page.wait("globalThis.__perf && globalThis.__perf.total", 400);
  const p = JSON.parse(await page.js("JSON.stringify(globalThis.__perf)"));
  const cards = await page.js("[...document.querySelectorAll('.cb-swap-card')].map(c=>c.title.split(' — ')[0]+(c.querySelector('em')?.textContent?'('+c.querySelector('em').textContent+')':'')).join(', ')");
  return { wall: ((Date.now() - t0) / 1000).toFixed(1) + "s", firstCard: ((p.firstCard || 0) / 1000).toFixed(1) + "s", inkBox: `${p["inkBox#"] || 0} × ${((p.inkBox || 0) / Math.max(1, p["inkBox#"] || 0)).toFixed(1)}ms`, cards };
};
const page = await launch({ profile: S + "electron-p1", port: 9601 });
console.log("engine:", await page.js("navigator.userAgent.match(/(Electron|Chrome)\\/[\\d.]+/g).join(' ')"));
try {
  console.log("cold, Swap right away:", await open(page, false, true));
  await sleep(40000); // the warm-up carries on and its measures are kept
  console.log("after a reload, Swap right away:", await open(page, false));
  console.log("files:", await page.js("JSON.stringify((globalThis.__CBS_FLA_LOADS__||[]).map(l=>[decodeURIComponent(l.url.split('/').pop()),l.kept,l.ms]))"));
} catch (e) { console.log("ERROR", e.message); await page.shot(S + "shots/electron_err.png"); } finally { page.close(); process.exit(0); }
