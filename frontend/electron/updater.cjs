"use strict";
/**
 * The desktop app keeps itself up to date from the CB server (no Apple signing needed).
 *
 * Two builds are published: "main" (current Electron, macOS 12 Monterey and later) and "legacy" (Electron 32, macOS 10.15 Catalina
 * and 11 Big Sur). The app picks by the Mac's own macOS version, so a Mac moved to a newer macOS moves to the main build by itself.
 *
 * On the server, per build: latest.json (version, the .zip and .dmg with their SHA-512 and size) and latest.json.sig, an Ed25519
 * signature of latest.json made with the release key (kept on the computer that builds releases, never on the server). The app has
 * the public key: a latest.json not signed with the release key, or a download whose SHA-512 is not the one signed, is never installed
 * (so plain HTTP cannot be used to slip in a different app).
 *
 * A newer version is downloaded in the background, unpacked next to the app's data, and installed when the app quits: a small script
 * waits for the app to close, swaps the app bundle for the new one (the old one is put back if that fails) and, after "Restart Now",
 * opens it again. Downloaded by the app itself, the new bundle carries no quarantine flag, so macOS opens it without asking.
 *
 * While an update downloads, a small window beside the app shows it (per cent, MB, then "Checking the download…" / "Unpacking…"), with
 * Hide (the download goes on), for background checks too; the Dock icon shows a progress bar and a per cent badge. The window is solid
 * (not see-through) and shown even if its page is slow to load, so it also appears on macOS 10.15–12; on 10.15 and 11 it is an ordinary
 * window with the Mac's own title bar. "Check for Updates…" opens it at once. What goes wrong is said there, or in the Mac's own message
 * when the menu was used, each with a Download button (the server's download page), so nobody is left on an old version without knowing.
 *
 * Only command line tools and options that macOS 10.15 has may be used here (plutil's "raw", which the version check used up to 0.1.30,
 * came with macOS 12: no update ever got through on 10.15 and 11). tools/desktop/catalina-update-test.cjs runs a whole update that way.
 * Unpacked apps are deleted with original-fs: Electron's fs reads app.asar as a folder and fails on it (up to 0.1.33, what a failed
 * update left in updates/ then stopped every later one).
 *
 * CB_UPDATE_URL overrides the server (checks); CB_UPDATE_OFF=1 turns updates off; CB_UPDATE_TEST=1 installs and restarts without asking,
 * CB_UPDATE_SOON=1 checks 3 s after start (checks).
 */
const { app, dialog, BrowserWindow, screen, shell } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
// The file system without Electron's reading of .asar files as folders: an unpacked app can only be deleted with it.
const plainFs = require("original-fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");
const PUBLIC_KEY = require("./update-key.cjs");

const DEFAULT_BASE = "http://122.180.242.125:3000/media/desktop";
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** macOS 12 Monterey is Darwin 21: the main build from there on, the legacy build before. */
function channelFor() {
  const darwin = Number.parseInt(os.release(), 10) || 0;
  return darwin >= 21 ? "main" : "legacy";
}

/** Whether version a is newer than b (numbers separated by dots). */
function newer(a, b) {
  const pa = String(a).split(".").map((n) => Number.parseInt(n, 10) || 0), pb = String(b).split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function get(url, { maxBytes = 1 << 20, toFile = null, onProgress = null } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const request = lib.get(url, { headers: { "Cache-Control": "no-cache", "User-Agent": `CharacterBazaarStudio/${app.getVersion()}` } }, (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        return get(new URL(response.headers.location, url).toString(), { maxBytes, toFile, onProgress }).then(resolve, reject);
      }
      if (response.statusCode !== 200) { response.resume(); return reject(new Error(`HTTP ${response.statusCode} for ${url}`)); }
      const total = Number(response.headers["content-length"]) || 0;
      const hash = crypto.createHash("sha512");
      let size = 0;
      if (toFile) {
        const out = fs.createWriteStream(toFile);
        response.on("data", (chunk) => { hash.update(chunk); size += chunk.length; onProgress?.(size, total); });
        response.pipe(out);
        out.on("finish", () => resolve({ size, sha512: hash.digest("hex") }));
        out.on("error", reject);
        response.on("error", reject);
        return;
      }
      const chunks = [];
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) { request.destroy(new Error("Response too large")); return; }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    });
    request.setTimeout(60000, () => request.destroy(new Error(`Timed out: ${url}`)));
    request.on("error", reject);
  });
}

function run(file, args) {
  return new Promise((resolve, reject) => execFile(file, args, { maxBuffer: 1 << 20 }, (error, stdout, stderr) => (error ? reject(new Error(`${file}: ${stderr || error.message}`)) : resolve(stdout))));
}

/** The version of an unpacked app, from its Info.plist: read here (it is XML), or by PlistBuddy, which every macOS has. */
async function versionOf(appPath) {
  const file = path.join(appPath, "Contents", "Info.plist");
  const found = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/.exec(fs.readFileSync(file, "utf8"));
  return (found ? found[1] : await run("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", file])).trim();
}

/** The progress window's page: the app's dialog look (dark header, grey body, blue bar), filled in by show(state). */
const PROGRESS_PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Updating CharacterBazaar Studio</title><style>
html,body{margin:0;height:100%;background:#616161;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif;color:#e6e6e6;-webkit-user-select:none;overflow:hidden}
.box{position:absolute;top:0;right:0;bottom:0;left:0;overflow:hidden;background:#616161}
header{height:40px;display:flex;align-items:center;justify-content:center;background:#424242;color:#fff;font-weight:600;font-size:14px;-webkit-app-region:drag}
main{padding:14px 20px 0}
#line{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.track{height:8px;margin:10px 0 6px;border-radius:4px;background:#3a3a3a;overflow:hidden}
.fill{height:100%;width:0;border-radius:4px;background:#2b67da;transition:width .15s linear}
.busy .fill{width:30%!important;animation:busy 1.1s ease-in-out infinite alternate}
@keyframes busy{from{transform:translateX(-40%)}to{transform:translateX(280%)}}
#amount{color:#c9c9c9;font-size:12px;min-height:16px}
.error #line{color:#ffb4b0;white-space:normal;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;font-size:12px}
.error main{padding-top:8px}
.error .track{display:none}
footer{position:absolute;right:16px;bottom:12px}
button{height:26px;min-width:80px;padding:0 16px;border:0;border-radius:13px;background:#3a3a3a;color:#fff;font:inherit;cursor:pointer}
button:hover{background:#333}
#get{display:none;margin-right:8px;background:#2b67da}
#get:hover{background:#2459c0}
.error #get{display:inline-block}
.titled header{display:none}
</style></head><body><div class="box" id="box"><header>Updating CharacterBazaar Studio</header><main>
<div id="line">Looking for the update…</div><div class="track"><div class="fill" id="fill"></div></div><div id="amount"></div></main>
<footer><button id="get" type="button" title="Open the download page" onclick="window.open('cb:download')">Download</button><button id="hide" type="button" title="The download goes on; the app's Dock icon still shows it" onclick="window.close()">Hide</button></footer></div>
<script>
function show(s){
  var box=document.getElementById('box'), fill=document.getElementById('fill');
  document.getElementById('line').textContent=s.line;
  document.getElementById('amount').textContent=s.amount||'';
  box.className='box'+(s.busy?' busy':'')+(s.error?' error':'');
  fill.style.width=(s.fraction>=0?Math.round(s.fraction*1000)/10:0)+'%';
  document.getElementById('hide').textContent=s.error?'Close':'Hide';
}
</script></body></html>`;
const PROGRESS_W = 368, PROGRESS_H = 140, HEADER_H = 40;
const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;

/** The .app bundle this app runs from (…/CharacterBazaar Studio.app). */
function bundlePath() {
  return path.resolve(process.execPath, "..", "..", "..");
}

function createUpdater({ log, window }) {
  const base = (process.env.CB_UPDATE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const channel = channelFor();
  const downloadPage = new URL("/download", base).toString();
  const folder = path.join(app.getPath("userData"), "updates");
  const box = (options) => { const w = window(); return w && !w.isDestroyed() && w.isVisible() ? dialog.showMessageBox(w, options) : dialog.showMessageBox(options); };
  /** A newer version unpacked and checked, waiting to be installed: { version, appPath, notes }. */
  let staged = null;
  let checking = null;
  let installOnQuit = false;
  let restartAfter = false;
  /** The check that is running was asked for from the menu: its result is told. */
  let askedNow = false;
  /** Said once a run: this copy cannot be replaced where it is. */
  let placeTold = false;

  // ---- Progress: the small window beside the app (Hide closes it, the download goes on), the Dock icon's bar and per cent badge.
  /** What the update is doing now (null: nothing): { line, amount, fraction (0–1, -1: not known), busy, error }. */
  let progress = null;
  let progressWindow = null;
  let lastSent = 0;
  let lastBadge = "";
  const dockBar = (fraction) => {
    // The badge ("42%") shows on every macOS, also when the bar is not drawn or the app has no window.
    const badge = fraction != null && fraction >= 0 ? `${Math.floor(Math.min(1, fraction) * 100)}%` : "";
    if (badge !== lastBadge && app.dock) { lastBadge = badge; try { app.dock.setBadge(badge); } catch (_) { /* no Dock */ } }
    const w = window();
    if (!w || w.isDestroyed()) return;
    // -1 takes the bar away; above 1 the bar runs without an end (checking, unpacking).
    w.setProgressBar(fraction == null ? -1 : fraction < 0 ? 2 : fraction);
  };
  const sendProgress = (force = false) => {
    const w = progressWindow;
    if (!w || w.isDestroyed() || !progress || w.webContents.isLoading()) return;
    const now = Date.now();
    if (!force && now - lastSent < 120) return;
    lastSent = now;
    w.webContents.executeJavaScript(`show(${JSON.stringify(progress)})`).catch(() => undefined);
  };
  /** Where the window opens: beside the app window (right of it, else left), never over the middle of the screen. */
  const besideApp = () => {
    const main = window();
    const bounds = main && !main.isDestroyed() ? main.getBounds() : null;
    const area = (bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay()).workArea;
    if (!bounds) return { x: area.x + area.width - PROGRESS_W - 24, y: area.y + 24 };
    const y = Math.max(area.y + 8, Math.min(bounds.y + 60, area.y + area.height - PROGRESS_H - 8));
    if (bounds.x + bounds.width + 12 + PROGRESS_W <= area.x + area.width) return { x: bounds.x + bounds.width + 12, y };
    if (bounds.x - 12 - PROGRESS_W >= area.x) return { x: bounds.x - 12 - PROGRESS_W, y };
    // The app fills the screen: its own top right corner, under the title bar.
    return { x: bounds.x + bounds.width - PROGRESS_W - 16, y };
  };
  function openProgress() {
    if (progressWindow && !progressWindow.isDestroyed()) { progressWindow.show(); return; }
    const at = besideApp();
    // Solid, not see-through: transparent windows are the part most likely not to draw on older macOS. On the oldest ones (the legacy
    // build) an ordinary window: the Mac's title bar in place of the page's header.
    const titled = channel === "legacy";
    const w = new BrowserWindow({
      ...at, width: PROGRESS_W, height: titled ? PROGRESS_H - HEADER_H : PROGRESS_H, useContentSize: true, frame: titled, transparent: false, backgroundColor: "#616161", roundedCorners: true,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, show: false, skipTaskbar: true,
      hasShadow: true, title: "Updating CharacterBazaar Studio",
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true },
    });
    progressWindow = w;
    const reveal = () => { if (!w.isDestroyed() && !w.isVisible()) w.showInactive(); };
    // Shown when its page has loaded, or after 1.5 s whatever happens (the page then fills in when it loads).
    const fallback = setTimeout(reveal, 1500);
    w.on("closed", () => { clearTimeout(fallback); if (progressWindow === w) { progressWindow = null; if (progress && progress.error) progress = null; } });
    // Its Download button: the server's download page, in the browser. Nothing else opens from it.
    w.webContents.setWindowOpenHandler(({ url }) => { if (url === "cb:download") { shell.openExternal(downloadPage); setImmediate(closeProgress); } return { action: "deny" }; });
    w.webContents.on("did-finish-load", () => { sendProgress(true); reveal(); });
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(titled ? PROGRESS_PAGE.replace("<html>", '<html class="titled">') : PROGRESS_PAGE)}`);
  }
  function closeProgress() {
    if (progressWindow && !progressWindow.isDestroyed()) progressWindow.close();
    progressWindow = null;
  }
  /** A new step: the window (when open) and the Dock bar follow it. */
  function setProgress(next) {
    const force = !progress || progress.line !== next.line || Boolean(next.error) !== Boolean(progress.error);
    progress = next;
    dockBar(next.error ? null : next.fraction);
    sendProgress(force);
  }
  function endProgress() {
    progress = null;
    dockBar(null);
    closeProgress();
  }

  async function manifest() {
    const url = `${base}/${channel}/latest.json`;
    const body = await get(url);
    const signature = (await get(`${url}.sig`)).toString("utf8").trim();
    const ok = crypto.verify(null, body, PUBLIC_KEY, Buffer.from(signature, "base64"));
    if (!ok) throw new Error("The update's signature does not match the release key: not installed");
    const data = JSON.parse(body.toString("utf8"));
    if (data.channel !== channel) throw new Error(`The update is for the ${data.channel} build, this Mac needs the ${channel} build`);
    return { data, url };
  }

  async function download(found) {
    const { data, url } = found;
    const zip = data.zip;
    if (!zip || !zip.url || !/^[0-9a-f]{128}$/.test(String(zip.sha512 || ""))) throw new Error("The update lists no download");
    fs.mkdirSync(folder, { recursive: true });
    // Earlier downloads and unpacked versions are let go.
    // One that cannot be removed never stops the update.
    for (const name of fs.readdirSync(folder)) {
      try { plainFs.rmSync(path.join(folder, name), { recursive: true, force: true }); } catch (error) { log("Old download not removed", name, error); }
    }
    const zipFile = path.join(folder, `${data.version}.zip`);
    let shown = -1;
    const title = `Downloading CharacterBazaar Studio ${data.version}`;
    setProgress({ line: title, amount: zip.size ? `0% · 0 of ${mb(zip.size)}` : "", fraction: 0 });
    const got = await get(new URL(zip.url, url).toString(), {
      toFile: zipFile,
      onProgress: (done, total) => {
        const whole = total || Number(zip.size) || 0;
        const percent = whole ? Math.floor((done / whole) * 100) : -1;
        if (percent >= 0 && percent % 10 === 0 && percent !== shown) { shown = percent; log("Update download", data.version, `${percent}%`); }
        setProgress({ line: title, amount: whole ? `${percent}% · ${mb(done)} of ${mb(whole)}` : mb(done), fraction: whole ? Math.min(1, done / whole) : -1 });
      },
    });
    setProgress({ line: "Checking the download…", amount: "", fraction: -1, busy: true });
    if (got.sha512 !== zip.sha512 || (zip.size && got.size !== zip.size)) {
      fs.rmSync(zipFile, { force: true });
      throw new Error("The downloaded update is not the one signed: not installed");
    }
    // A folder of its own each time: never on top of what an earlier try left.
    const unpacked = fs.mkdtempSync(path.join(folder, `${data.version}-`));
    setProgress({ line: "Unpacking…", amount: "", fraction: -1, busy: true });
    await run("/usr/bin/ditto", ["-x", "-k", zipFile, unpacked]);
    fs.rmSync(zipFile, { force: true });
    const appName = fs.readdirSync(unpacked).find((name) => name.endsWith(".app"));
    if (!appName) throw new Error("The update has no app in it");
    const appPath = path.join(unpacked, appName);
    // The new app's own version, as a last check that it is the one listed.
    const inside = await versionOf(appPath);
    if (inside !== String(data.version)) throw new Error(`The update says ${data.version} but holds ${inside}`);
    return { version: String(data.version), appPath, notes: String(data.notes || "") };
  }

  /** Why this copy cannot replace itself ("" when it can): run from the .dmg or a folder this user may not change. */
  function placeProblem() {
    const target = bundlePath();
    if (!target.endsWith(".app")) return "it is not running from an app";
    try { fs.accessSync(path.dirname(target), fs.constants.W_OK); return ""; } catch (_) { /* told below */ }
    return "this copy cannot be replaced where it is. Move it to Applications, or install the new version from the download page";
  }

  /** The menu was used: the Mac's own message, with a way to the download page. */
  async function tellFailed(message, detail) {
    const { response } = await box({ type: "warning", message, detail, buttons: ["Download", "Close"], defaultId: 0, cancelId: 1 });
    if (response === 0) shell.openExternal(downloadPage);
  }

  const LOOKING = { line: "Looking for the update…", amount: "", fraction: -1, busy: true };
  /** Looks for a newer version; `asked` (the menu): shows that it looks, and tells the user what it found. */
  async function check(asked = false) {
    if (checking) {
      // Asked while a background check or download runs: what it does is shown. (Ready to install: its message is already open.)
      if (asked && !staged) { askedNow = true; if (!progress) setProgress(LOOKING); openProgress(); }
      return checking;
    }
    askedNow = asked;
    checking = (async () => {
      let downloading = false;
      try {
        if (staged) { if (askedNow) await offer(); return; }
        if (askedNow) { setProgress(LOOKING); openProgress(); }
        const found = await manifest();
        if (!newer(found.data.version, app.getVersion())) {
          log("Up to date", { channel, version: app.getVersion() });
          endProgress();
          if (askedNow) await box({ type: "info", message: "CharacterBazaar Studio is up to date", detail: `Version ${app.getVersion()} (${channel} build).` });
          return;
        }
        log("Update found", { channel, from: app.getVersion(), to: found.data.version });
        downloading = true;
        const problem = placeProblem();
        if (problem) {
          log("Update not possible here", bundlePath());
          if (!askedNow && placeTold) return;
          placeTold = true;
          throw new Error(problem);
        }
        // Background checks too: the window says the app is updating (Hide closes it, the download goes on).
        openProgress();
        staged = await download(found);
        installOnQuit = true;
        log("Update ready", staged);
        endProgress();
        await offer();
      } catch (error) {
        log("Update check failed", error);
        // Short enough to read: without the address the server was asked for.
        const why = String(error && error.message ? error.message : error).replace(/ for https?:\/\/\S+/, "");
        if (askedNow) {
          endProgress();
          await tellFailed(downloading ? "CharacterBazaar Studio could not be updated" : "Could not check for updates", `${why[0].toUpperCase()}${why.slice(1)}.`);
        } else if (downloading) {
          setProgress({ line: `CharacterBazaar Studio could not be updated: ${why}`, amount: "", fraction: 0, error: true });
          openProgress();
        } else endProgress();
      } finally {
        checking = null;
        askedNow = false;
      }
    })();
    return checking;
  }

  async function offer() {
    if (!staged) return;
    // Checks (tools/desktop): install and restart without asking.
    if (process.env.CB_UPDATE_TEST === "1") { restartAfter = true; app.quit(); return; }
    const { response } = await box({
      type: "info",
      buttons: ["Restart Now", "Later"],
      defaultId: 0,
      cancelId: 1,
      message: `CharacterBazaar Studio ${staged.version} is ready`,
      detail: `${staged.notes ? `${staged.notes}\n\n` : ""}It is installed when you restart the app${"\n"}(or when you quit it).`,
    });
    if (response === 0) { restartAfter = true; app.quit(); }
  }

  /** On quit: the waiting version replaces this app once it has closed (and is opened again after "Restart Now"). */
  function installOnExit() {
    if (!installOnQuit || !staged) return;
    installOnQuit = false;
    const target = bundlePath();
    if (!target.endsWith(".app")) { log("Update not installed: not running from an app bundle", target); return; }
    try { fs.accessSync(path.dirname(target), fs.constants.W_OK); } catch (_) { log("Update not installed: no permission to write", path.dirname(target)); return; }
    const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    const script = [
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
      `old=${q(`${target}.replaced`)}`,
      `rm -rf "$old"`,
      `if mv ${q(target)} "$old" && mv ${q(staged.appPath)} ${q(target)}; then rm -rf "$old"; else [ -d "$old" ] && [ ! -d ${q(target)} ] && mv "$old" ${q(target)}; fi`,
      `xattr -dr com.apple.quarantine ${q(target)} 2>/dev/null`,
      // Opened again as usual; a test copy (CB_USER_DATA) is started directly so it keeps its own data folder and update server.
      !restartAfter ? "true" : process.env.CB_USER_DATA ? `nohup ${q(path.join(target, "Contents", "MacOS", path.basename(process.execPath)))} >/dev/null 2>&1 &` : `open ${q(target)}`,
    ].join("\n");
    log("Installing update on exit", { version: staged.version, target, restart: restartAfter });
    spawn("/bin/bash", ["-c", script], { detached: true, stdio: "ignore" }).unref();
  }

  app.on("will-quit", installOnExit);
  let started = false;
  function start() {
    if (started || process.env.CB_UPDATE_OFF === "1" || process.platform !== "darwin") return;
    started = true;
    setTimeout(() => check(false), process.env.CB_UPDATE_SOON === "1" ? 3000 : 15000);
    setInterval(() => check(false), CHECK_EVERY_MS).unref();
  }

  return { start, check, channel };
}

module.exports = { createUpdater, channelFor, newer };
