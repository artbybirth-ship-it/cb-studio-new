/**
 * Answers the editor's /api requests on the phone: what the desktop app's Next.js routes do (frontend/app/api/*),
 * saved with src/lib/project-store.ts. Messages come from frontend/lib/mobile/bridge.ts; keep the types in step with it.
 * Requests the phone cannot answer yet get a 404 with a short reason, which the editor shows as an error.
 */
import { randomUUID } from 'expo-crypto';

import type { ExportedFile } from '@/editor/export-receiver';
import { saveMediaFile } from '@/lib/media';
import {
  addScene,
  createProject,
  deleteScene,
  getProject,
  listFullProjects,
  setProjectThumbnail,
  updateScene,
} from '@/lib/project-store';

type FormPart = [name: string, value: string | { name: string; type: string; base64: string }];

export type PhoneRequest = {
  id: number;
  type: 'api';
  method: string;
  url: string;
  body?: string | { form: FormPart[] };
};

export type PhoneReply = { id: number; status: number; body?: unknown };

type Answer = { status: number; body?: unknown };

const ok = (body: unknown, status = 200): Answer => ({ status, body });
const fail = (status: number, detail: string): Answer => ({ status, body: { detail } });

function jsonBody(request: PhoneRequest): Record<string, unknown> {
  if (typeof request.body !== 'string' || !request.body) return {};
  try {
    const parsed = JSON.parse(request.body);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function formBody(request: PhoneRequest) {
  const parts = typeof request.body === 'object' && request.body ? request.body.form : [];
  return {
    text: (name: string) => {
      const part = parts.find(([key, value]) => key === name && typeof value === 'string');
      return part ? String(part[1]) : '';
    },
    file: (name: string) => {
      const part = parts.find(([key, value]) => key === name && typeof value === 'object');
      return part && typeof part[1] === 'object' ? part[1] : null;
    },
  };
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const safeExt = (name: string) => {
  const match = /\.([a-z0-9]{1,9})$/i.exec(name);
  return match ? `.${match[1].toLowerCase()}` : '';
};

const MAX_PICTURE_BYTES = 30 * 1024 * 1024;

async function route(request: PhoneRequest, onFile: (file: ExportedFile) => void): Promise<Answer> {
  const url = new URL(request.url, 'http://phone');
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  let match: RegExpExecArray | null;

  // ---- Projects
  if (path === '/api/projects' && method === 'GET') return ok(await listFullProjects());
  if (path === '/api/projects' && method === 'POST') {
    const body = jsonBody(request);
    const project = await createProject({
      title: String(body.title || 'Untitled'),
      width: Number(body.width) || 1920,
      height: Number(body.height) || 1080,
      fps: Number(body.fps) || 30,
    });
    return ok(project, 201);
  }
  if ((match = /^\/api\/projects\/([^/]+)$/.exec(path)) && method === 'GET') {
    const project = await getProject(decodeURIComponent(match[1]));
    return project ? ok(project) : fail(404, 'project not found');
  }
  if ((match = /^\/api\/projects\/([^/]+)\/add_scene$/.exec(path)) && method === 'POST') {
    const scene = await addScene(decodeURIComponent(match[1]));
    return scene ? ok(scene, 201) : fail(404, 'project not found');
  }
  if ((match = /^\/api\/projects\/([^/]+)\/thumbnail$/.exec(path)) && method === 'POST') {
    const file = formBody(request).file('file');
    if (!file) return fail(400, 'file is required');
    const project = await setProjectThumbnail(decodeURIComponent(match[1]), base64ToBytes(file.base64));
    return project ? ok(project) : fail(404, 'project not found');
  }

  // ---- Scenes
  if ((match = /^\/api\/scenes\/([^/]+)$/.exec(path))) {
    const sceneId = decodeURIComponent(match[1]);
    if (method === 'PATCH') {
      const body = jsonBody(request);
      const scene = await updateScene(sceneId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        duration_seconds: typeof body.duration_seconds === 'number' ? body.duration_seconds : undefined,
        editor_data: body.editor_data && typeof body.editor_data === 'object' ? (body.editor_data as never) : undefined,
      });
      return scene ? ok(scene) : fail(404, 'scene not found');
    }
    if (method === 'DELETE') {
      const result = await deleteScene(sceneId);
      if (result === 'not-found') return fail(404, 'scene not found');
      if (result === 'last-scene') return fail(400, 'a project needs at least one scene');
      return { status: 204 };
    }
  }

  // ---- Pictures and sounds the person adds (File › Import, backgrounds, voice)
  if (path === '/api/assets/upload' && method === 'POST') {
    const form = formBody(request);
    const file = form.file('file');
    const kind = form.text('kind');
    if (!file) return fail(400, 'file is required');
    if (kind !== 'background' && kind !== 'audio') return fail(400, 'This kind of file cannot be added on the phone yet');
    const bytes = base64ToBytes(file.base64);
    if (bytes.length > MAX_PICTURE_BYTES) return fail(400, 'file is too large; max 30 MB');
    const id = randomUUID();
    const url = await saveMediaFile(`assets/${kind}/${id.replace(/-/g, '')}${safeExt(file.name)}`, bytes);
    return ok(
      {
        id,
        project: form.text('project') || null,
        kind,
        name: file.name.slice(0, 200),
        url,
        metadata: { mimeType: file.type, size: bytes.length, originalName: file.name },
        created_at: new Date().toISOString(),
      },
      201,
    );
  }

  // ---- Characters: the desktop importer, on the phone (src/editor/character-library.ts).
  if (path === '/api/assets/character-library') {
    const library = await import('@/editor/character-library');
    if (method === 'GET') return library.listCharacters();
    if (method === 'POST' && typeof request.body === 'object' && request.body) {
      const file = formBody(request).file('file');
      if (!file) return fail(400, 'file is required');
      return library.installCharacterFile(base64ToBytes(file.base64), file.name);
    }
    if (method === 'POST') return library.duplicateCharacter(jsonBody(request));
    if (method === 'DELETE') return library.deleteCharacterPackage(url.searchParams.get('packageId') || '');
    if (method === 'PATCH') return library.changeCharacterPackage(jsonBody(request));
  }
  // What CB Studio remembers (the spelling dictionary's added words, the names given to parts): the desktop's own code, kept in
  // Auto Lip Sync's speech model (src/editor/speech-model.ts): is it here, and if not, how far is its download.
  if (path === '/api/lipsync/model/prepare' && method === 'POST') {
    const { prepareSpeechModel } = await import('@/editor/speech-model');
    const state = await prepareSpeechModel();
    return 'error' in state ? fail(502, state.error) : ok(state);
  }

  // memory.json next to the phone's store (frontend/app/api/assets/memory/route.ts).
  if (path === '/api/assets/memory') {
    const memory = await import('@frontend/lib/server/memory');
    if (method === 'GET') return ok(await memory.readMemory());
    if (method === 'POST') {
      const result = await memory.addToMemory(jsonBody(request));
      return 'error' in result ? { status: 400, body: result } : ok(result);
    }
  }
  // File › Save and File › Open file (.cb). The phone packs the file and picks it itself: a big one does not go through the page.
  if (path === '/api/project-files/phone-save' && method === 'POST') {
    const files = await import('@/lib/project-file');
    const { project, title } = jsonBody(request);
    if (!project || typeof project !== 'object') return fail(400, 'project is required');
    const { file, missing } = await files.saveProjectFile(project as Record<string, unknown>, String(title || ''));
    onFile(file);
    return ok({ name: file.name, missing });
  }
  if (path === '/api/project-files/phone-open' && method === 'POST') {
    const files = await import('@/lib/project-file');
    return ok(await files.openProjectFile());
  }
  // Backgrounds, FX and SFX libraries: empty on the phone for now.
  if (path === '/api/assets/media-library' && method === 'GET') return ok({ packages: [], items: [] });
  if (path === '/api/assets/fonts' && method === 'GET') return ok([]);

  return fail(404, `Not available on the phone yet (${method} ${path})`);
}

/** One request from the editor, answered. Never throws: errors become a 500 the editor can show. onFile: a file made for the person. */
export async function answerEditorRequest(request: PhoneRequest, onFile: (file: ExportedFile) => void): Promise<PhoneReply> {
  try {
    const answer = await route(request, onFile);
    return { id: request.id, ...answer };
  } catch (error) {
    return { id: request.id, status: 500, body: { detail: error instanceof Error ? error.message : String(error) } };
  }
}
