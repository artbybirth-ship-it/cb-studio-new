// The Node CDP driver (cdp.mjs) for the desktop app: starts Electron (frontend/electron/main.cjs) on EDITOR_URL (use localhost, not 127.0.0.1: next dev serves its scripts to localhost only) with its own user data folder.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

export async function launch({ port = 9581, width = 1700, height = 1000, profile }) {
  mkdirSync(profile, { recursive: true });
  const chrome = spawn("/Volumes/Animation/In House Projects/CB Studio/CharacterBazaarStudio_New_code_ND/frontend/node_modules/.bin/electron", ["/Volumes/Animation/In House Projects/CB Studio/CharacterBazaarStudio_New_code_ND/frontend/electron/main.cjs", `--remote-debugging-port=${port}`], { stdio: "ignore", env: { ...process.env, CB_USER_DATA: profile, ELECTRON_DEV_URL: process.env.EDITOR_URL } });
  let tabs;
  for (let i = 0; i < 300; i += 1) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.some((t) => t.type === "page" && t.url.includes("/editor/"))) break; } catch { /* not yet */ } await sleep(200); }
  tabs = tabs.filter((t) => t.url.includes("/editor/"));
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
