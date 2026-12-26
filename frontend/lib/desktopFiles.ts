// .cb files opened from Finder in the desktop app (electron/main.cjs + preload.cjs). A browser has
// no bridge, so everything here does nothing there.

/** bytes: the file as it is on disk (a .cb ZIP); text: older apps' JSON .cb read as text. */
export type DesktopOpenedFile = { path: string; name: string; bytes?: Uint8Array; text?: string; error?: string };
type Bridge = {
  takeOpenFiles: () => Promise<DesktopOpenedFile[]>;
  onOpenFilesWaiting: (callback: () => void) => () => void;
  writeProjectFile: (path: string, data: Uint8Array) => Promise<{ name: string }>;
};

export const desktopBridge = (): Bridge | null =>
  typeof window === "undefined" ? null : ((window as Window & { cbDesktop?: Bridge }).cbDesktop ?? null);

// Which file each project came from, for this window (kept over page reloads): Save writes that
// file again, and the same file opened twice goes back to its project instead of making a copy.
const PROJECT_KEY = "cb-desktop-file:";
const FILE_KEY = "cb-desktop-project:";
const stored = (key: string) => { try { return window.sessionStorage.getItem(key); } catch { return null; } };

export const desktopFileOf = (projectId: string) => stored(PROJECT_KEY + projectId);
export const desktopProjectOf = (filePath: string) => stored(FILE_KEY + filePath);

export function rememberDesktopFile(projectId: string, filePath: string) {
  try {
    window.sessionStorage.setItem(PROJECT_KEY + projectId, filePath);
    window.sessionStorage.setItem(FILE_KEY + filePath, projectId);
  } catch { /* storage off: Save asks where, like a browser */ }
}

export function forgetDesktopFile(projectId: string) {
  const filePath = desktopFileOf(projectId);
  try {
    window.sessionStorage.removeItem(PROJECT_KEY + projectId);
    if (filePath && desktopProjectOf(filePath) === projectId) window.sessionStorage.removeItem(FILE_KEY + filePath);
  } catch { /* nothing kept */ }
}

// The open editor saves its last changes before another project is opened over it (EditorShell).
let beforeLeave: (() => Promise<void>) | null = null;
export const setBeforeLeave = (fn: (() => Promise<void>) | null) => { beforeLeave = fn; };
export const runBeforeLeave = async () => { await beforeLeave?.(); };
