import { api, type ProjectFileMissing } from "@/lib/api";
import { cleanFps } from "@/lib/frameRate";
import { desktopBridge, desktopFileOf, desktopProjectOf, forgetDesktopFile, rememberDesktopFile, type DesktopOpenedFile } from "@/lib/desktopFiles";
import { isPhoneApp } from "@/lib/mobile/bridge";
import { rememberSavedFile } from "@/lib/fileSaveState";
import type { EditorData, Project, Scene } from "@/types";

// ".cb" project files carry everything the project shows, like an Animate .fla: a ZIP with the
// project's scenes, layers and settings (project.json) and every character package (all its poses)
// and media file it uses. The server packs and unpacks them (lib/server/cbBundle.ts, Django
// projects/project_files.py); opening one on another computer adds its characters to that
// computer's library. Version 1 files are plain JSON with only the project: they still open.

export const CB_FILE_FORMAT = "cb-studio-project";
export const CB_FILE_VERSION = 2;

export type CbProjectFile = {
  format: typeof CB_FILE_FORMAT;
  version: number;
  savedAt: string;
  /** fps: missing in files from before projects had one (30). */
  project: { title: string; width: number; height: number; fps?: number };
  scenes: Array<{ name: string; order: number; duration_seconds: number; editor_data: EditorData }>;
};

const CB_TYPES = [{ description: "CB Studio project", accept: { "application/x-cb-studio": [".cb"] } }];

type WritableHandle = { name: string; createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> };
type ReadableHandle = { name: string; getFile: () => Promise<File> };
type PickerWindow = Window & {
  showSaveFilePicker?: (options: unknown) => Promise<WritableHandle>;
  showOpenFilePicker?: (options: unknown) => Promise<Array<ReadableHandle & WritableHandle>>;
};

// The file each project was last saved to / opened from in this session: Save writes it
// again without asking (like Animate); Save As picks a new one.
const fileHandles = new Map<string, WritableHandle>();
export const rememberProjectFile = (projectId: string, handle: WritableHandle) => fileHandles.set(projectId, handle);

export const buildProjectFile = (project: Project, scenes: Scene[]): CbProjectFile => ({
  format: CB_FILE_FORMAT,
  version: CB_FILE_VERSION,
  savedAt: new Date().toISOString(),
  project: { title: project.title, width: project.width, height: project.height, fps: cleanFps(project.fps) },
  scenes: [...scenes].sort((a, b) => a.order - b.order).map((scene) => ({
    name: scene.name, order: scene.order, duration_seconds: scene.duration_seconds, editor_data: scene.editor_data,
  })),
});

export const parseProjectFile = (text: string): CbProjectFile => {
  let data: Partial<CbProjectFile>;
  try { data = JSON.parse(text); } catch { throw new Error("This is not a CB Studio project file."); }
  if (data?.format !== CB_FILE_FORMAT || !data.project || !Array.isArray(data.scenes) || data.scenes.length === 0) {
    throw new Error("This is not a CB Studio project file.");
  }
  if (Number(data.version) > CB_FILE_VERSION) throw new Error("This project was saved by a newer CB Studio. Please update the app.");
  return data as CbProjectFile;
};

/** "Rudra (character), bg.png" for a notice: what a project uses that isn't here. */
const missingList = (missing: ProjectFileMissing[]) => {
  const names = [...new Set(missing.map((item) => item.what === "character" ? `${item.name} (character)` : item.path.split("/").pop() || item.path))];
  return names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ");
};

// A notice for the editor to show once the opened project's page is up (lib/projectFile → EditorShell).
const OPEN_NOTICE_KEY = "cb-open-notice:";
type OpenNotice = { text: string; kind: "info" | "error" };
function rememberOpenNotice(projectId: string, installed: string[], missing: ProjectFileMissing[]) {
  const notice: OpenNotice | null = missing.length
    ? { kind: "error", text: `This project file doesn't have everything it uses, so some layers are empty: ${missingList(missing)}. Open the .cb on the computer it was made on and save it again.` }
    : installed.length ? { kind: "info", text: `Added to your library from the project file: ${installed.join(", ")}` } : null;
  if (!notice) return;
  try { window.sessionStorage.setItem(OPEN_NOTICE_KEY + projectId, JSON.stringify(notice)); } catch { /* storage off: no notice */ }
}
export function takeOpenNotice(projectId: string): OpenNotice | null {
  try {
    const raw = window.sessionStorage.getItem(OPEN_NOTICE_KEY + projectId);
    if (!raw) return null;
    window.sessionStorage.removeItem(OPEN_NOTICE_KEY + projectId);
    return JSON.parse(raw) as OpenNotice;
  } catch { return null; }
}

/** A .cb file's contents (a ZIP, or a version 1 JSON file): its missing characters and media are put
 *  in place on this computer / server, and its project file comes back. */
async function unpackProjectFile(data: Blob, name: string): Promise<{ file: CbProjectFile; installed: string[]; missing: ProjectFileMissing[] }> {
  const head = new Uint8Array(await data.slice(0, 4).arrayBuffer());
  const zip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  // A JSON file is checked here first, so a file that isn't a project never reaches the server.
  if (!zip) parseProjectFile(await data.text());
  const result = await api.unpackProjectFile(data, name);
  return { file: parseProjectFile(JSON.stringify(result.file)), installed: result.installed || [], missing: result.missing || [] };
}

const fileNameFor = (title: string) => `${(title || "Untitled Project").replace(/[\\/:*?"<>|]+/g, " ").trim() || "Untitled Project"}.cb`;

/** "shared": the phone app shows its own Share sheet for the file. */
type SaveResult = { status: "saved" | "downloaded" | "cancelled" | "shared"; name: string; missing: ProjectFileMissing[] };

/**
 * Write the project to a .cb file, with its characters and media packed in. Chrome, Edge and the
 * desktop app show the system "Save as" window (first time, or with saveAs); other browsers
 * download the file instead. missing: what the project uses that isn't on this computer.
 */
export async function saveProjectFile(projectId: string, file: CbProjectFile, saveAs = false): Promise<SaveResult> {
  if (isPhoneApp()) return { status: "shared", ...await api.saveProjectFileOnPhone(file, file.project.title) };
  // Desktop app, a project opened from a .cb in Finder: Save writes that file again.
  const bridge = desktopBridge();
  const desktopPath = saveAs ? null : desktopFileOf(projectId);
  if (bridge && desktopPath) {
    const { data, missing } = await api.packProjectFile(file);
    const written = await bridge.writeProjectFile(desktopPath, new Uint8Array(await data.arrayBuffer()));
    return { status: "saved", name: written.name, missing };
  }
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (picker) {
    let handle = saveAs ? undefined : fileHandles.get(projectId);
    if (!handle) {
      try {
        handle = await picker({ suggestedName: fileNameFor(file.project.title), types: CB_TYPES });
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return { status: "cancelled", name: "", missing: [] };
        throw cause;
      }
    }
    // Packed after the place is picked, before anything is written: a failed pack leaves the old file.
    const { data, missing } = await api.packProjectFile(file);
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
    fileHandles.set(projectId, handle);
    forgetDesktopFile(projectId);
    return { status: "saved", name: handle.name, missing };
  }
  const { data, missing } = await api.packProjectFile(file);
  const url = URL.createObjectURL(new Blob([data], { type: "application/x-cb-studio" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: fileNameFor(file.project.title) });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { status: "downloaded", name: link.download, missing };
}

/** The notice for a save that couldn't pack everything (the project uses what isn't here). */
export const saveMissingNotice = (missing: ProjectFileMissing[]) =>
  missing.length ? `Saved, but these aren't on this computer, so the file doesn't have them: ${missingList(missing)}` : "";

/** Let the user pick a .cb file. Returns null when they cancel. */
type PickedProjectFile = { file: CbProjectFile; installed: string[]; missing: ProjectFileMissing[]; handle?: WritableHandle };
export async function pickProjectFile(): Promise<PickedProjectFile | null> {
  if (isPhoneApp()) {
    const opened = await api.openProjectFileOnPhone();
    return opened && { ...opened, file: parseProjectFile(JSON.stringify(opened.file)) };
  }
  const picker = (window as PickerWindow).showOpenFilePicker;
  if (picker) {
    let handles: Array<ReadableHandle & WritableHandle>;
    try {
      handles = await picker({ types: CB_TYPES, multiple: false });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return null;
      throw cause;
    }
    const picked = handles[0];
    if (!picked) return null;
    const chosen = await picked.getFile();
    return { ...await unpackProjectFile(chosen, chosen.name), handle: picked };
  }
  const chosen = await new Promise<File | null>((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".cb" });
    input.addEventListener("change", () => resolve(input.files?.[0] || null), { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
  return chosen ? unpackProjectFile(chosen, chosen.name) : null;
}

/**
 * Pick a .cb file and turn it into a new project (all scenes). Returns the new project id, or
 * null when the user cancels. beforeCreate runs after the pick (e.g. flush the editor autosave).
 */
export async function openProjectFileAsNew(beforeCreate?: () => Promise<void>): Promise<string | null> {
  const picked = await pickProjectFile();
  if (!picked) return null;
  await beforeCreate?.();
  const createdId = await createProjectFromFile(picked.file);
  if (picked.handle) rememberProjectFile(createdId, picked.handle);
  rememberOpenNotice(createdId, picked.installed, picked.missing);
  return createdId;
}

/** A new project (all scenes) made from a .cb file's contents. Returns its id. */
async function createProjectFromFile(file: CbProjectFile): Promise<string> {
  const created = await api.createProject(file.project.title || "Untitled Project", file.project.width, file.project.height, cleanFps(file.project.fps));
  const scenes = [...file.scenes].sort((a, b) => a.order - b.order);
  for (let index = 0; index < scenes.length; index += 1) {
    const target = index === 0 && created.scenes[0] ? created.scenes[0] : await api.addScene(created.id);
    await api.updateScene(target.id, { name: scenes[index].name, duration_seconds: scenes[index].duration_seconds, editor_data: scenes[index].editor_data });
  }
  // As it now is in the app: closing it unchanged asks nothing (lib/fileSaveState).
  const opened = await api.getProject(created.id);
  rememberSavedFile(created.id, buildProjectFile(opened, opened.scenes));
  return created.id;
}

/**
 * Desktop app: a .cb double-clicked in Finder. The same file opened again in this window goes back
 * to its project (like Animate); otherwise it becomes a new project that Save writes back to.
 * beforeCreate runs first (the open editor saves its last changes). Returns the project id.
 */
export async function openDesktopProjectFile(opened: DesktopOpenedFile, beforeCreate?: () => Promise<void>): Promise<string> {
  if (opened.error || (opened.bytes == null && opened.text == null)) throw new Error(opened.error || `Could not read ${opened.name}`);
  const known = desktopProjectOf(opened.path);
  if (known) {
    try { await api.getProject(known); return known; } catch { forgetDesktopFile(known); }
  }
  let unpacked: Awaited<ReturnType<typeof unpackProjectFile>>;
  try {
    const data = opened.bytes != null ? new Blob([new Uint8Array(opened.bytes)]) : new Blob([opened.text ?? ""], { type: "application/json" });
    unpacked = await unpackProjectFile(data, opened.name);
  } catch (cause) {
    throw new Error(`${opened.name}: ${cause instanceof Error ? cause.message : "not a CB Studio project file."}`);
  }
  await beforeCreate?.();
  const createdId = await createProjectFromFile(unpacked.file);
  rememberDesktopFile(createdId, opened.path);
  rememberOpenNotice(createdId, unpacked.installed, unpacked.missing);
  return createdId;
}

/** "Edited 2 h ago" style label for project lists. */
export const formatEditedAgo = (iso: string) => {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "Edited just now";
  if (seconds < 3600) return `Edited ${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `Edited ${Math.round(seconds / 3600)} h ago`;
  const days = Math.round(seconds / 86400);
  return days === 1 ? "Edited yesterday" : days < 30 ? `Edited ${days} days ago` : `Edited ${new Date(iso).toLocaleDateString()}`;
};
