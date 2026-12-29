const { app, BrowserWindow, Menu, shell, dialog, utilityProcess, ipcMain } = require("electron");
const net = require("net");
const path = require("path");
const http = require("http");
const fs = require("fs");
const os = require("os");

const { createUpdater } = require("./updater.cjs");

// Checks (tools/desktop): a separate data folder, so a test copy of the app never touches the user's own projects.
if (process.env.CB_USER_DATA) app.setPath("userData", process.env.CB_USER_DATA);

// Shared memory for the editor page: Auto Lip Sync then listens on several cores (public/vendor/lipsync/worker.mjs).
app.commandLine.appendSwitch("enable-features", "SharedArrayBuffer");

let mainWindow = null;
let updater = null;
let packagedUiPromise = null;
let uiServerProcess = null;
let windowPromise = null;

// ---- .cb project files opened from Finder (double-click, "Open With", a drop on the Dock icon).
// macOS sends "open-file", which can come before the app is ready: the paths wait here until the
// page takes them (preload.cjs → cbDesktop.takeOpenFiles). Only these files, and the ones the
// page saved through it, may be read or written by the page.
const pendingOpenFiles = [];
const desktopFiles = new Set();
const isCbFile = (file) => typeof file === "string" && path.extname(file).toLowerCase() === ".cb";

function queueOpenFile(file) {
  if (!isCbFile(file)) return;
  const resolved = path.resolve(file);
  log("Open .cb file", resolved);
  desktopFiles.add(resolved);
  if (!pendingOpenFiles.includes(resolved)) pendingOpenFiles.push(resolved);
  try { app.addRecentDocument(resolved); } catch (_) {}
  if (!app.isReady()) return;
  ensureWindow().then((win) => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    // The page asks for the waiting files when it loads; a page already open is told to ask now.
    if (!win.webContents.isLoading()) win.webContents.send("cb:open-files-waiting");
  }).catch((error) => log("Could not show the window for an opened file", error));
}

app.on("open-file", (event, file) => {
  event.preventDefault();
  queueOpenFile(file);
});
// Windows / Linux pass the file on the command line (the Mac uses open-file).
const cbFilesIn = (argv) => (argv || []).slice(app.isPackaged ? 1 : 2).filter((arg) => isCbFile(arg) && fs.existsSync(arg));

ipcMain.handle("cb:take-open-files", () => {
  const files = pendingOpenFiles.splice(0);
  return files.map((file) => {
    try {
      // The file as it is: a .cb is a ZIP with the project's characters and media (lib/server/cbBundle.ts).
      return { path: file, name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)) };
    } catch (error) {
      return { path: file, name: path.basename(file), error: `Could not read ${path.basename(file)}: ${error.message}` };
    }
  });
});

ipcMain.handle("cb:write-project-file", (_event, file, data) => {
  const resolved = typeof file === "string" ? path.resolve(file) : "";
  if (!desktopFiles.has(resolved) || !isCbFile(resolved)) throw new Error("This file can't be saved from here. Use Save As.");
  if (!(data instanceof Uint8Array) || !data.length) throw new Error("Nothing to save.");
  // Write beside it, then swap in: a failed save never leaves half a file.
  const temp = path.join(path.dirname(resolved), `.${path.basename(resolved)}.${process.pid}.saving`);
  fs.writeFileSync(temp, data);
  fs.renameSync(temp, resolved);
  return { name: path.basename(resolved) };
});

function logPath() {
  return path.join(os.homedir(), "Library", "Logs", "CharacterBazaar Studio", "main.log");
}

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.map((value) => {
    if (value instanceof Error) return value.stack || value.message;
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch (_) { return String(value); }
  }).join(" ")}\n`;
  try {
    const file = logPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line);
  } catch (_) {}
  try { console.log(line.trim()); } catch (_) {}
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 3210;
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 90000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let finished = false;
    let lastLoggedStatus = null;
    const done = (fn, value) => {
      if (finished) return;
      finished = true;
      fn(value);
    };
    const retry = (lastError) => {
      if (finished) return;
      if (Date.now() - started > timeoutMs) {
        const suffix = lastError ? ` Last error: ${lastError.message || lastError}` : "";
        return done(reject, new Error(`Local UI server did not start in time.${suffix}\nLog: ${logPath()}`));
      }
      setTimeout(poll, 300);
    };
    const poll = () => {
      if (finished) return;
      const req = http.get(url, (res) => {
        const status = res.statusCode || 500;
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => { if (body.length < 12000) body += chunk; });
        res.on("end", () => {
          if (status >= 200 && status < 500) return done(resolve);
          const compact = body.replace(/\s+/g, " ").slice(0, 2000);
          if (lastLoggedStatus !== status) {
            log("UI probe returned server error", { url, status, body: compact });
            lastLoggedStatus = status;
          }
          retry(new Error(`HTTP ${status}${compact ? `: ${compact}` : ""}`));
        });
      });
      req.on("error", retry);
      req.setTimeout(2500, () => req.destroy(new Error("UI probe timeout")));
    };
    poll();
  });
}

function attachServerLogs(child) {
  if (child.stdout) {
    child.stdout.on("data", (chunk) => {
      const msg = String(chunk || "").trim();
      if (msg) log("[ui-server stdout]", msg);
    });
  }
  if (child.stderr) {
    child.stderr.on("data", (chunk) => {
      const msg = String(chunk || "").trim();
      if (msg) log("[ui-server stderr]", msg);
    });
  }
  child.on("message", (message) => log("[ui-server message]", message));
  child.on("exit", (code) => log("Packaged UI utility process exited", { code }));
}

async function startPackagedNext() {
  if (packagedUiPromise) return packagedUiPromise;

  packagedUiPromise = (async () => {
    const port = await freePort();
    const root = path.join(process.resourcesPath, "nextapp");
    const requiredServerFiles = path.join(root, ".next", "required-server-files.json");
    const runner = path.join(__dirname, "next-server-runner.cjs");

    log("V103 starting self-contained packaged UI", {
      root,
      runner,
      port,
      resourcesPath: process.resourcesPath,
      arch: process.arch,
      platform: process.platform,
    });

    if (!fs.existsSync(requiredServerFiles)) {
      throw new Error(`Packaged Next.js build is incomplete: ${requiredServerFiles} is missing.\nLog: ${logPath()}`);
    }
    if (!fs.existsSync(runner)) {
      throw new Error(`Packaged UI runner is missing: ${runner}\nLog: ${logPath()}`);
    }

    const env = {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      NEXT_MANUAL_SIG_HANDLE: "true",
      CB_NEXTAPP_ROOT: root,
      CB_NEXTAPP_PORT: String(port),
      // v103 local desktop storage: no Django/Postgres process is required for
      // projects, scenes, file uploads, or the universal character library.
      CB_LOCAL_DATA_DIR: path.join(app.getPath("userData"), "local-data"),
    };

    uiServerProcess = utilityProcess.fork(runner, [root, String(port)], {
      env,
      stdio: "pipe",
      serviceName: "CharacterBazaar Studio UI Server",
    });
    attachServerLogs(uiServerProcess);

    const url = `http://127.0.0.1:${port}/dashboard`;
    await waitForServer(url, 90000);
    log("V103 packaged UI is ready", url);
    return url;
  })();

  try {
    return await packagedUiPromise;
  } catch (error) {
    packagedUiPromise = null;
    try { uiServerProcess?.kill(); } catch (_) {}
    uiServerProcess = null;
    throw error;
  }
}

function createApplicationMenu() {
  const template = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { label: "Check for Updates…", click: () => updater?.check(true) },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "File",
      submenu: [
        {
          label: "New Project",
          accelerator: "CmdOrCtrl+N",
          click: () => {
            if (!mainWindow) return;
            try {
              const dashboardUrl = new URL(mainWindow.webContents.getURL());
              dashboardUrl.pathname = "/dashboard";
              dashboardUrl.search = "?newProject=1";
              dashboardUrl.hash = "";
              mainWindow.loadURL(dashboardUrl.toString()).catch((error) => {
                log("Could not open new project dialog", error);
              });
            } catch (error) {
              log("Could not build dashboard URL for new project", error);
            }
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function ensureWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) return Promise.resolve(mainWindow);
  if (!windowPromise) {
    windowPromise = createWindow().then(() => mainWindow).finally(() => { windowPromise = null; });
  }
  return windowPromise;
}

async function createWindow() {
  const url = app.isPackaged
    ? await startPackagedNext()
    : (process.env.ELECTRON_DEV_URL || "http://127.0.0.1:3000/dashboard");

  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    backgroundColor: "#111111",
    title: "CharacterBazaar Studio",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  const win = mainWindow;
  win.on("closed", () => { if (mainWindow === win) mainWindow = null; });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target)) shell.openExternal(target);
    return { action: "deny" };
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => log("Renderer process gone", details));
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    log("Renderer failed to load", { errorCode, errorDescription, validatedURL });
  });

  await mainWindow.loadURL(url);
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
else {
  app.on("second-instance", (_event, argv) => {
    const files = cbFilesIn(argv);
    if (files.length) { files.forEach(queueOpenFile); return; }
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    createApplicationMenu();
    // Unpackaged (development) runs show Electron's own icon in the Dock; the packaged app gets build/icon.icns from its bundle.
    if (!app.isPackaged && process.platform === "darwin" && app.dock) {
      try { app.dock.setIcon(path.join(__dirname, "..", "build", "icon.png")); } catch { /* the icon file is optional in development */ }
    }
    cbFilesIn(process.argv).forEach(queueOpenFile);
    // Updates from the CB server (electron/updater.cjs): the packaged app only. There before the window, so "Check for Updates…" always
    // answers; its own checks start when the first page has loaded, or after a minute if that page never finishes.
    let late = null;
    if (app.isPackaged) {
      updater = createUpdater({ log, window: () => mainWindow });
      log("Updates", { channel: updater.channel, version: app.getVersion(), macOS: process.getSystemVersion() });
      late = setTimeout(() => { log("The first page is still loading: updates start anyway"); updater.start(); }, 60000);
    }
    await ensureWindow();
    clearTimeout(late);
    updater?.start();
  }).catch((error) => {
    log("Application startup failed", error);
    dialog.showErrorBox(
      "CharacterBazaar Studio",
      `${String(error && error.message ? error.message : error)}\n\nDiagnostic log:\n${logPath()}`,
    );
    app.quit();
  });
}

app.on("before-quit", () => {
  try { uiServerProcess?.kill(); } catch (_) {}
  uiServerProcess = null;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) ensureWindow().catch((error) => log("Reopen failed", error));
});
