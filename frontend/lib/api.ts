import type { AnimationPlanResponse, Asset, ColorReplacement, EditorData, EditorObject, Project, RenderJob, Scene } from "@/types";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import type { MediaLibraryItem, MediaLibraryPackage, MediaLibraryResponse, MediaLibraryType } from "@/lib/mediaLibrary";
import { isPhoneApp, phoneRequest } from "@/lib/mobile/bridge";

// Same-origin URLs are intentional. The browser always talks to the Next.js host
// (localhost or LAN IP), and Next rewrites these requests to Docker services.

export type CharacterLibraryPackageResponse = {
  id: string;
  name: string;
  url: string;
  created_at: string;
  characterCount: number;
  actionCount: number;
  scope?: "custom";
  userNamed?: boolean;
};

export type CharacterLibraryResponse = {
  packages: CharacterLibraryPackageResponse[];
  characters: Html5CharacterLibraryCharacter[];
};

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const AI = process.env.NEXT_PUBLIC_AI_URL || "/ai-api";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  // Inside the phone app the phone answers instead of a server (lib/mobile/bridge.ts).
  if (isPhoneApp()) {
    const reply = await phoneRequest(url, init);
    if (reply.status >= 400) {
      const payload = reply.body as { detail?: string; error?: string } | undefined;
      throw new Error(payload?.detail || payload?.error || `Request failed (${reply.status})`);
    }
    return (reply.status === 204 ? undefined : reply.body) as T;
  }
  const headers = new Headers(init?.headers || {});
  if (!(init?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...init, headers, cache: "no-store" });
  if (!response.ok) throw await failureOf(response);
  if (response.status === 204) return undefined as T;
  return response.json();
}

/** The error a failed request reports: the server's own message when it gave one. */
async function failureOf(response: Response): Promise<Error> {
  const contentType = response.headers.get("content-type") || "";
  let detail = `Request failed (${response.status} ${response.statusText})`;
  try {
    if (contentType.includes("application/json")) {
      const payload = await response.json();
      detail = payload?.detail || payload?.error || payload?.message || detail;
    } else {
      const text = (await response.text()).trim();
      // Never dump a full Next/Django HTML error page into the dashboard.
      if (text && !text.startsWith("<!DOCTYPE") && !text.startsWith("<html")) {
        detail = text.slice(0, 400);
      }
    }
  } catch {
    // Keep the concise status message.
  }
  return new Error(detail);
}

/** What a .cb uses that this computer / server doesn't have (lib/server/cbBundle.ts). */
export type ProjectFileMissing = { name: string; what: "character" | "file"; path: string };

export const api = {
  listProjects: () => request<Project[]>(`${API}/projects`),
  getProject: (id: string) => request<Project>(`${API}/projects/${id}`),
  createProject: (title: string, width = 1280, height = 720, fps = 30) => request<Project>(`${API}/projects`, { method: "POST", body: JSON.stringify({ title, width, height, fps }) }),
  addScene: (projectId: string) => request<Scene>(`${API}/projects/${projectId}/add_scene`, { method: "POST" }),
  deleteScene: (sceneId: string) => request<void>(`${API}/scenes/${sceneId}`, { method: "DELETE" }),
  uploadProjectThumbnail: (projectId: string, image: Blob) => {
    const form = new FormData();
    form.append("file", image, "thumbnail.jpg");
    return request<Project>(`${API}/projects/${projectId}/thumbnail`, { method: "POST", body: form });
  },
  updateScene: (sceneId: string, body: Partial<{ name: string; duration_seconds: number; editor_data: EditorData }>) =>
    request<Scene>(`${API}/scenes/${sceneId}`, { method: "PATCH", body: JSON.stringify(body) }),
  /** format: mp4 / gif / jpeg / png; a JPEG / PNG is the frame at `time` (seconds) of `scene`. */
  startRender: (projectId: string, options: { format?: string; resolution?: string; time?: number; scene?: string } = {}) =>
    request<RenderJob>(`${API}/projects/${projectId}/render`, { method: "POST", body: JSON.stringify(options) }),
  getRender: (jobId: string) => request<RenderJob>(`${API}/renders/${jobId}`),
  uploadAsset: (projectId: string, kind: "background" | "audio", file: File) => {
    const form = new FormData();
    form.append("project", projectId);
    form.append("kind", kind);
    form.append("file", file);
    return request<Asset>(`${API}/assets/upload`, { method: "POST", body: form });
  },
  /** A font from this computer (Text panel), with its family and style for the team's font list. */
  uploadFont: (projectId: string, file: File, meta: Record<string, string>) => {
    const form = new FormData();
    form.append("project", projectId);
    form.append("kind", "font");
    form.append("file", file);
    for (const [key, value] of Object.entries(meta)) form.append(key, value);
    return request<Asset>(`${API}/assets/upload`, { method: "POST", body: form });
  },
  listFonts: () => request<import("@/lib/localFonts").TeamFont[]>(`${API}/assets/fonts`),
  listCharacterLibraries: () => request<CharacterLibraryResponse>(`${API}/assets/character-library`),
  uploadCharacterLibrary: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ package: CharacterLibraryPackageResponse; characters: Html5CharacterLibraryCharacter[] }>(`${API}/assets/character-library`, { method: "POST", body: form });
  },

  /** Editor "Upload custom": no admin login; the package is tagged scope=custom. */
  uploadCustomCharacter: (file: File) => {
    const form = new FormData();
    form.append("scope", "custom");
    form.append("file", file);
    // duplicate:true = this exact export was already uploaded; the saved copy is returned.
    return request<{ package: CharacterLibraryPackageResponse; characters: Html5CharacterLibraryCharacter[]; duplicate?: boolean }>(`${API}/assets/character-library`, { method: "POST", body: form });
  },

  deleteCharacterLibraryPackage: (packageId: string) =>
    request<void>(`${API}/assets/character-library?packageId=${encodeURIComponent(packageId)}`, { method: "DELETE" }),
  /** Saves recolour rules on a My characters package (every future use gets them). */
  setCustomCharacterColors: (packageId: string, colorReplacements: ColorReplacement[]) =>
    request<{ packageId: string; colorReplacements: ColorReplacement[] }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, colorReplacements }) }),
  /** Auto rig: the character's name code (renames its folders and every link to them), or the names of one pose's parts. */
  setCharacterCode: (packageId: string, change: import("@/lib/rig").CodeChange) =>
    request<{ characters: Html5CharacterLibraryCharacter[]; scenesUpdated: number }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, ...change }) }),
  /** Auto rig "Move up": the character's fixes, kept next to its .fla (lib/native/fixes). */
  setCharacterFixes: (packageId: string, flaUrl: string, fixes: import("@/lib/native/fixes").PartFix[]) =>
    request<unknown>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, rigFixes: { flaUrl, fixes } }) }),
  setPartNames: (packageId: string, characterId: string, actionId: string, change: { rigNames?: import("@/lib/html5CharacterCatalog").RigNames; rigRemoved?: string[] }) =>
    request<unknown>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, characterId, actionId, ...change }) }),
  /** Unused symbols left out of a character's Library ([] = put back). */
  setLibraryRemoved: (packageId: string, characterId: string, libraryRemoved: string[]) =>
    request<{ characterId: string; libraryRemoved: string[] }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, characterId, libraryRemoved }) }),
  /** A character's master thumbnail: one of its poses, a picture (image = a data: address), or null = automatic. */
  setMasterThumb: (packageId: string, characterId: string, masterThumb: { actionId: string } | { image: string } | null) =>
    request<{ characterId: string; masterThumb: import("@/lib/html5CharacterCatalog").MasterThumb | null }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, characterId, masterThumb }) }),
  /** A pose's saved library picture (lib/poseThumbs.ts): image = a data: address; null = none (the app draws it again). */
  setPoseThumb: (packageId: string, characterId: string, actionId: string, poseThumb: { image: string; kind: "auto" | "frame" | "custom"; frame?: number; colors?: string } | null, replaces?: string) =>
    request<{ actionId: string; poseThumb: import("@/lib/html5CharacterCatalog").PoseThumb | null }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, characterId, actionId, poseThumb, ...(replaces !== undefined ? { replaces } : {}) }) }),
  /** Character Pose editor: Delete pose from Library. dryRun: only how many scenes show the pose. */
  removePose: (packageId: string, characterId: string, actionId: string, dryRun = false) =>
    request<{ actionId: string; scenes: number; removed: boolean }>(`${API}/assets/character-library?scope=custom`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId, characterId, removePose: actionId, dryRun }) }),
  /** Full copy of a My characters package under a new name (the original stays as it is). */
  duplicateCustomCharacter: (packageId: string, name: string, characterId?: string) =>
    request<{ package: { id: string; name: string }; characters: Html5CharacterLibraryCharacter[] }>(`${API}/assets/character-library?scope=custom`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duplicateOf: packageId, name, characterId }) }),
  deleteCustomCharacter: (packageId: string) =>
    request<void>(`${API}/assets/character-library?scope=custom&packageId=${encodeURIComponent(packageId)}`, { method: "DELETE" }),
  listMediaLibrary: (type: MediaLibraryType) =>
    request<MediaLibraryResponse>(`${API}/assets/media-library?type=${encodeURIComponent(type)}`),
  uploadMediaLibrary: (type: MediaLibraryType, file: File) => {
    const form = new FormData();
    form.append("type", type);
    form.append("file", file);
    return request<{ package: MediaLibraryPackage; items: MediaLibraryItem[]; skipped: string[] }>(`${API}/assets/media-library`, { method: "POST", body: form });
  },
  /** One picture into the Backgrounds library, with the small PNG its card shows. */
  uploadOwnBackground: (file: File, thumb: Blob | null) => {
    const form = new FormData();
    form.append("type", "backgrounds");
    form.append("own", "1");
    form.append("file", file);
    if (thumb) form.append("thumb", thumb, "thumb.png");
    return request<{ items: MediaLibraryItem[] }>(`${API}/assets/media-library`, { method: "POST", body: form });
  },
  deleteMediaLibraryPackage: (type: MediaLibraryType, packageId: string) =>
    request<void>(`${API}/assets/media-library?type=${encodeURIComponent(type)}&packageId=${encodeURIComponent(packageId)}`, { method: "DELETE" }),
  /** Save: the .cb file for a project file, with every character package and media file it uses packed in. */
  packProjectFile: async (projectFile: unknown) => {
    const form = new FormData();
    form.append("project", new Blob([JSON.stringify(projectFile)], { type: "application/json" }), "project.json");
    const response = await fetch(`${API}/project-files/pack`, { method: "POST", body: form, cache: "no-store" });
    if (!response.ok) throw await failureOf(response);
    let missing: ProjectFileMissing[] = [];
    try { missing = JSON.parse(decodeURIComponent(response.headers.get("X-CB-Missing") || "%5B%5D")); } catch { /* none reported */ }
    return { data: await response.blob(), missing };
  },
  /** Open: puts a .cb file's missing characters and media in place; gives back its project file. */
  unpackProjectFile: (file: Blob, name = "project.cb") => {
    const form = new FormData();
    form.append("file", file, name);
    return request<{ file: unknown; installed: string[]; missing: ProjectFileMissing[] }>(`${API}/project-files/unpack`, { method: "POST", body: form });
  },
  /** Phone app only (mobile/src/lib/project-file.ts): the phone packs the .cb itself and offers to share it. */
  saveProjectFileOnPhone: (project: unknown, title: string) =>
    request<{ name: string; missing: ProjectFileMissing[] }>(`${API}/project-files/phone-save`, { method: "POST", body: JSON.stringify({ project, title }) }),
  /** Phone app only: the phone lets the person pick a .cb and unpacks it. null: cancelled. */
  openProjectFileOnPhone: () =>
    request<{ file: unknown; installed: string[]; missing: ProjectFileMissing[] } | null>(`${API}/project-files/phone-open`, { method: "POST" }),
  getAdminSession: () => request<{ authenticated: boolean }>(`${API}/admin/session`),
  adminLogin: (loginId: string, password: string) =>
    request<{ authenticated: boolean }>(`${API}/admin/session`, { method: "POST", body: JSON.stringify({ loginId, password }) }),
  adminLogout: () => request<void>(`${API}/admin/session`, { method: "DELETE" }),

  planAnimation: (prompt: string, width: number, height: number, duration: number, characters: EditorObject[]) =>
    request<AnimationPlanResponse>(`${AI}/v1/animation/plan`, {
      method: "POST",
      body: JSON.stringify({
        prompt,
        scene: { width, height, duration },
        characters: characters.map((character) => ({
          id: character.id,
          name: character.name,
          x: character.x,
          y: character.y,
          parts: (character.sourceParts || []).map((part) => part.key),
          actions: character.assetKind === "animate-createjs" ? ["talk"] : [],
        })),
      }),
    }),
  generateBackground: (prompt: string, width: number, height: number) =>
    request<{ image_url: string; provider: string; prompt: string }>(`${AI}/v1/generate/background`, {
      method: "POST",
      body: JSON.stringify({ prompt, width, height }),
    }),
};
