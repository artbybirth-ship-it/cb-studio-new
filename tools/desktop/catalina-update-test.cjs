#!/usr/bin/env node
/**
 * Runs whole updates of the legacy build (macOS 10.15 and 11) on this Mac as they go on Catalina: the real app of a built release, made an
 * older version (0.1.0) with the updater of this working copy in it, updates itself to that release from a server on this Mac.
 *
 *   node tools/desktop/catalina-update-test.cjs [--release 0.1.30] [--case auto,menu,late,damaged,locked,current,built]
 *        [--channel main] (the build for macOS 12 and later, with nothing held back)
 *
 * As on Catalina: the system says it is Darwin 19, and the command line options it does not have fail as they do there (plutil's "raw").
 * The cases that update start with an app a failed update left unpacked in updates/ (up to 0.1.33 it could not be deleted: Electron
 * reads app.asar as a folder, "ENOTDIR … rmdir", so nothing was downloaded again).
 * It cannot show what Catalina itself draws. Everything is in a temporary folder; the user's own app, data and log are not touched.
 *   auto     the check a start makes: downloaded, installed, opened again        menu     "Check for Updates…"
 *   late     the menu while the first page has not loaded yet                    damaged  a damaged download: told, Download button
 *   locked   an app in a folder that cannot be written: told, nothing downloaded current  the menu when up to date
 *   built    the release's own updater, as packed (0.1.30 and before: the update never gets through; later ones must update)
 */
const { execFileSync, spawn } = require("child_process");
const fs = require("fs"), http = require("http"), os = require("os"), path = require("path");
const root = path.resolve(__dirname, "../.."), front = path.join(root, "frontend");
const option = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const release = option("--release", require(path.join(front, "package.json")).version);
const channel = option("--channel", "legacy");
const built = path.join(front, "dist/release", release, channel);
const cases = option("--case", "auto,menu,late,damaged,locked,current").split(",");
const shots = option("--shots", "");
const zip = path.join(built, fs.readdirSync(built).find((f) => f.endsWith("-update-universal.zip")));
const asar = path.join(front, "node_modules/.bin/asar");
const T = fs.mkdtempSync(path.join(os.tmpdir(), "cb-catalina-"));
// Up to 0.1.30 the packed updater used a macOS 12 option: on Catalina its updates always failed.
const faulty = channel === "legacy" && Number(release.split(".")[2]) <= 30 && release.startsWith("0.1.");
const newerThan33 = !release.startsWith("0.1.") || Number(release.split(".")[2]) > 33;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Loaded before the app: Catalina's answers, the menu clicked, messages answered and written down, windows written down. */
const PRELUDE = `
const os = require("os"), cp = require("child_process"), fs = require("fs"), T = process.env.CBT_DIR;
const note = (what, data) => fs.appendFileSync(T + "/events.log", JSON.stringify({ at: Math.round(process.uptime() * 10) / 10, what, ...data }) + "\\n");
const old = process.env.CBT_CHANNEL === "legacy";
if (old) os.release = () => "19.6.0";
os.homedir = () => T;
const real = cp.execFile;
cp.execFile = (file, args, opts, done) => {
  note("tool", { file, args: args.slice(0, 3) });
  if (old && /plutil$/.test(file) && args.includes("raw")) return done(new Error("exit 1"), "", "raw: Unknown format specifier");
  return real(file, args, opts, done);
};
const { app, dialog, shell, Menu, BrowserWindow } = require("electron");
dialog.showMessageBox = async (...a) => { const o = a[a.length - 1]; note("message", { message: o.message, detail: o.detail, buttons: o.buttons, parent: a.length > 1 }); return { response: Number(process.env.CBT_ANSWER || 0) }; };
shell.openExternal = async (url) => { note("browser", { url }); };
app.on("browser-window-created", (_e, w) => setTimeout(() => {
  if (w.isDestroyed() || w.getTitle() !== "Updating CharacterBazaar Studio") return;
  const [cw, ch] = w.getContentSize(), b = w.getBounds(); note("progress window", { content: [cw, ch], outer: [b.width, b.height] });
  let n = 0; const timer = setInterval(async () => {
    if (w.isDestroyed()) { clearInterval(timer); note("progress window closed", {}); return; }
    try {
      const s = await w.webContents.executeJavaScript("({line:document.getElementById('line').textContent,amount:document.getElementById('amount').textContent,error:/error/.test(document.getElementById('box').className),get:getComputedStyle(document.getElementById('get')).display})");
      note("shows", { visible: w.isVisible(), ...s });
      if (process.env.CBT_SHOTS && n < 40) { const id = w.getMediaSourceId().split(":")[1]; real("/usr/sbin/screencapture", ["-x", "-o", "-l" + id, process.env.CBT_SHOTS + "-" + String(n++).padStart(2, "0") + ".png"], () => {}); }
      if (s.error && process.env.CBT_GET) { process.env.CBT_GET = ""; await w.webContents.executeJavaScript("document.getElementById('get').click()", true); }
    } catch (_) {}
  }, 700);
}, 300));
const click = () => { const item = Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label.startsWith("Check for Updates")); note("menu", {}); item.click(); };
if (process.env.CBT_MENU === "ready") app.whenReady().then(() => setTimeout(click, 1200));
if (process.env.CBT_MENU === "shown") app.on("browser-window-created", (_e, w) => { if (!process.env.CBT_DONE) { process.env.CBT_DONE = "1"; w.webContents.once("did-finish-load", () => setTimeout(click, 1500)); } });
require("./electron/main.cjs");
`;

function makeApp(dir, { version, own }) {
  const apps = path.join(dir, "Apps");
  fs.mkdirSync(apps, { recursive: true });
  execFileSync("/bin/cp", ["-Rc", path.join(T, "base/CharacterBazaar Studio.app"), apps]); // a clone: no room taken
  const bundle = path.join(apps, "CharacterBazaar Studio.app"), pack = path.join(bundle, "Contents/Resources/app.asar"), open = path.join(dir, "asar");
  execFileSync(asar, ["extract", pack, open]);
  const pkg = JSON.parse(fs.readFileSync(path.join(open, "package.json"), "utf8"));
  fs.writeFileSync(path.join(open, "package.json"), JSON.stringify({ ...pkg, version, main: "catalina.cjs" }));
  fs.writeFileSync(path.join(open, "catalina.cjs"), PRELUDE);
  if (!own) for (const f of fs.readdirSync(path.join(front, "electron")).filter((n) => n.endsWith(".cjs"))) fs.copyFileSync(path.join(front, "electron", f), path.join(open, "electron", f));
  fs.rmSync(pack);
  execFileSync(asar, ["pack", open, pack]);
  return bundle;
}
function packedVersion(bundle) {
  const at = fs.mkdtempSync(path.join(T, "v-"));
  execFileSync(asar, ["extract-file", path.join(bundle, "Contents/Resources/app.asar"), "package.json"], { cwd: at });
  return JSON.parse(fs.readFileSync(path.join(at, "package.json"), "utf8")).version;
}

const asked = {};
const server = http.createServer((req, res) => {
  const [, name, ...rest] = req.url.split("/"), file = path.join(built, path.basename(decodeURIComponent(rest.join("/"))));
  (asked[name] ||= []).push(path.basename(file));
  if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
  const size = fs.statSync(file).size;
  res.setHeader("Content-Length", size);
  if (!file.endsWith(".zip")) { fs.createReadStream(file).pipe(res); return; }
  // The download takes some seconds, so its window can be looked at.
  const input = fs.createReadStream(file, { highWaterMark: 4 << 20 });
  let first = true;
  input.on("data", (chunk) => { input.pause(); if (first && name === "damaged") chunk = Buffer.concat([Buffer.from([chunk[0] ^ 1]), chunk.subarray(1)]); first = false; res.write(chunk, () => setTimeout(() => input.resume(), 80)); });
  input.on("end", () => res.end());
});

async function runCase(name) {
  const dir = path.join(T, name), from = name === "current" ? release : "0.1.0";
  fs.mkdirSync(dir);
  const bundle = makeApp(dir, { version: from, own: name === "built" });
  const env = { ...process.env, CBT_DIR: dir, CBT_CHANNEL: channel, CB_USER_DATA: path.join(dir, "data"), CB_UPDATE_URL: `http://127.0.0.1:${server.address().port}/${name}/media/desktop`, CB_UPDATE_SOON: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  if (shots) env.CBT_SHOTS = path.join(shots, name);
  if (name === "menu" || name === "current") env.CBT_MENU = "shown";
  if (name === "late") env.CBT_MENU = "ready";
  if (name === "damaged") env.CBT_GET = "1";
  if (name === "locked") { env.CBT_MENU = "shown"; fs.chmodSync(path.dirname(bundle), 0o555); }
  // What a failed update leaves behind: an unpacked app in updates/. (A packed updater from before 0.1.34 cannot get past it.)
  const left = path.join(dir, "data", "updates", "0.1.22");
  const leftover = name !== "built" || newerThan33;
  if (leftover) { fs.mkdirSync(left, { recursive: true }); execFileSync("/bin/cp", ["-Rc", path.join(T, "base/CharacterBazaar Studio.app"), left]); }
  const child = spawn(path.join(bundle, "Contents/MacOS/CharacterBazaar Studio"), [], { env, stdio: "ignore" });
  let gone = false; child.on("exit", () => { gone = true; });
  const events = () => { try { return fs.readFileSync(path.join(dir, "events.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  const log = () => { try { return fs.readFileSync(path.join(dir, "Library/Logs/CharacterBazaar Studio/main.log"), "utf8"); } catch { return ""; } };
  const updates = ["auto", "menu", "late"].includes(name) || (name === "built" && !faulty);
  const over = () => (updates ? gone && fs.existsSync(bundle) && !fs.existsSync(`${bundle}.replaced`) && packedVersion(bundle) === release
    : name === "damaged" ? events().some((e) => e.what === "browser") : name === "built" ? /Update check failed/.test(log()) : events().some((e) => e.what === "message"));
  for (let i = 0; i < 180 && !over(); i += 1) await sleep(500);
  await sleep(updates ? 4000 : 1500);
  if (name === "locked") fs.chmodSync(path.dirname(bundle), 0o755);
  // Only the copies started here (the updated one has opened itself again): by their own path.
  const running = () => { try { return execFileSync("/usr/bin/pgrep", ["-f", `${dir}/Apps/`]).toString().trim().split("\n").map(Number); } catch { return []; } };
  const reopened = updates && running().length > 0;
  for (const pid of running()) { try { process.kill(pid); } catch { /* gone */ } }
  await sleep(800);
  const e = events(), version = packedVersion(bundle), shown = e.filter((x) => x.what === "shows"), said = e.filter((x) => x.what === "message");
  const checks = {
    auto: [["updated", version === release], ["opened again", reopened], ["progress seen", shown.some((s) => s.visible && /\d+%/.test(s.amount))]],
    menu: [["updated", version === release], ["opened again", reopened], ["progress seen", shown.some((s) => s.visible && /\d+%/.test(s.amount))]],
    late: [["updated", version === release], ["progress seen", shown.some((s) => s.visible && /\d+%/.test(s.amount))]],
    damaged: [["not installed", version === from], ["told in the window", shown.some((s) => s.error && s.get !== "none")], ["Download opens the page", e.some((x) => x.what === "browser" && /\/download$/.test(x.url))]],
    locked: [["not installed", version === from], ["told, with Download", said.some((s) => /could not be updated/.test(s.message) && s.buttons[0] === "Download")], ["nothing downloaded", !(asked[name] || []).some((f) => f.endsWith(".zip"))]],
    current: [["says up to date", said.some((s) => /up to date/.test(s.message))], ["progress closed", !shown.some((s) => s.error)]],
    built: !faulty ? [["updated", version === release], ["opened again", reopened], ["progress seen", shown.some((s) => s.visible && /\d+%/.test(s.amount))]] : [["never gets through (the old fault)", version === from && /Unknown format specifier/.test(log())]],
  }[name];
  if (leftover && updates) checks.push(["leftover cleared", !fs.existsSync(left)]);
  const bad = checks.filter(([, ok]) => !ok);
  console.log(`${bad.length ? "FAIL" : "ok  "} ${name}: ${checks.map(([what, ok]) => `${what}${ok ? "" : " NO"}`).join(", ")}`);
  if (bad.length || process.argv.includes("--events")) console.log(e.filter((x, i) => x.what !== "shows" || i % 4 === 0).map((x) => `      ${JSON.stringify(x)}`).join("\n"), "\n", log().split("\n").filter((l) => /pdat|rror/.test(l)).slice(-12).join("\n"));
  return !bad.length;
}

(async () => {
  execFileSync("/usr/bin/ditto", ["-x", "-k", zip, path.join(T, "base")]);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const results = [];
  try {
    for (let i = 0; i < cases.length; i += 3) results.push(...await Promise.all(cases.slice(i, i + 3).map(runCase))); // three at a time
  } finally { server.close(); server.closeAllConnections?.(); fs.rmSync(T, { recursive: true, force: true }); }
  if (results.includes(false)) process.exit(1);
  console.log(`${channel === "legacy" ? "Catalina updates" : "Updates"} (${channel}, ${release}): all passed`);
})().catch((error) => { console.error(error); process.exit(1); });
