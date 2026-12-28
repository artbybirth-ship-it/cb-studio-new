import type { CbProjectFile } from "@/lib/projectFile";

// What each project looked like when its .cb file was last saved or opened, so closing a project asks
// "Save changes?" only when there is something the file doesn't have (as Animate does).
const KEY = "cb-saved-file:";

/** The same text for the same content, whatever order the server gives an object's keys in. */
const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).filter((key) => record[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
};

const signatureOf = (file: CbProjectFile) => {
  const text = stable({ project: file.project, scenes: file.scenes });
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return `${text.length}:${(hash >>> 0).toString(36)}`;
};

export function rememberSavedFile(projectId: string, file: CbProjectFile) {
  try { window.localStorage.setItem(KEY + projectId, signatureOf(file)); } catch { /* storage off: closing asks */ }
}

/** A project never saved to a .cb counts as changed once it has anything in it. */
export function hasUnsavedFileChanges(projectId: string, file: CbProjectFile): boolean {
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(KEY + projectId); } catch { /* storage off */ }
  if (saved) return saved !== signatureOf(file);
  return file.scenes.some((scene) => (scene.editor_data?.objects?.length ?? 0) > 0);
}
