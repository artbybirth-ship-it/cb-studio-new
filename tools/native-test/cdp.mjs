// A tiny Chrome DevTools driver (no Playwright here): launch headless Chrome, evaluate, real mouse and keys, screenshots.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

export async function launch({ port = 9581, width = 1700, height = 1000, profile }) {
  mkdirSync(profile, { recursive: true });
  const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore" });
  let tabs;
  for (let i = 0; i < 100; i += 1) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); } }
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok) => ws.addEventListener("open", ok));
  let n = 0; const waiting = new Map(); const errors = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === "Runtime.exceptionThrown") errors.push(msg.params.exceptionDetails.exception?.description?.slice(0, 300) || msg.params.exceptionDetails.text);
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") errors.push("console: " + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
  });
  const cmd = (method, params = {}) => new Promise((ok) => { n += 1; waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  await cmd("Runtime.enable"); await cmd("Page.enable");
  await cmd("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const js = async (expression) => { const r = await cmd("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
  const mouse = (type, x, y, extra = {}) => cmd("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
  const page = {
    errors, cmd, js,
    goto: (url) => cmd("Page.navigate", { url }),
    async click(x, y, count = 1) { for (let i = 1; i <= count; i += 1) { await mouse("mousePressed", x, y, { clickCount: i }); await mouse("mouseReleased", x, y, { clickCount: i }); } await sleep(400); },
    async move(x, y) { await mouse("mouseMoved", x, y, { button: "none" }); },
    async clickSel(sel, index = 0) { const at = await js(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${index}];if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); if (!at) throw new Error(`no ${sel}`); await page.click(at[0], at[1]); },
    count: (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`),
    async key(key, code, vk, modifiers = 0) { await cmd("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers }); await cmd("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(300); },
    async type(text) { await cmd("Input.insertText", { text }); await sleep(300); },
    async wait(expression, seconds = 60) { for (let i = 0; i < seconds * 4; i += 1) { if (await js(expression)) return true; await sleep(250); } return false; },
    async shot(path) { const r = await cmd("Page.captureScreenshot", { format: "png" }); writeFileSync(path, Buffer.from(r.result.data, "base64")); },
    close() { try { ws.close(); } catch { /* */ } chrome.kill(); },
  };
  return page;
}
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Swap from another character: clicks the first card of "From other Characters" that can be clicked (it fills the upper section with
 * that character's matching parts or poses), waits for them, then clicks the first one that can be picked (the ask popup opens).
 */
export async function pickFromOther(page) {
  await page.clickSel(".cb-swap-others .cb-swap-card:not([aria-disabled=true])");
  await page.wait("document.querySelector('.cb-swap-own')?.dataset.browsing && document.querySelector('.cb-swap-own .cb-swap-card:not([aria-disabled=true])') && !document.querySelector('.cb-swap-own .cb-swap-card-wait')", 300);
  await sleep(800);
  await page.clickSel(".cb-swap-own .cb-swap-card:not([aria-disabled=true])");
}
