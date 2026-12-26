/**
 * The app's own little web server (lighttpd, @dr.pogodin/react-native-static-server). It serves <documents>/www,
 * the editor and the person's media, at http://127.0.0.1:<port> for the editor's WebView. Only this phone can reach it.
 * Why a server and not file://: the editor loads its files with fetch() and workers, which do not work from file://.
 *
 * The server is native code: it exists only in the app's own builds (EAS development or release build), not in Expo Go.
 * So it is loaded only when the editor opens. Loaded at start-up, it would stop the whole app in Expo Go.
 */
import type StaticServer from '@dr.pogodin/react-native-static-server';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { AppState, Platform } from 'react-native';

import { prepareEditorFiles } from '@/editor/editor-files';
import { wwwRoot } from '@/lib/media';

/**
 * Always the same port: the editor keeps settings (panels, recent colours, autosave) in the WebView's storage, which
 * belongs to the page's origin, and a new port would be a new origin each time.
 */
const PORT = 47321;
const HOST = '127.0.0.1';
const ORIGIN = `http://${HOST}:${PORT}`;

export const NEEDS_DEVELOPMENT_BUILD =
  'The editor needs the app’s own build (EAS development build). It cannot run inside Expo Go. See mobile/README.md.';

let server: StaticServer | null = null;
let starting: Promise<string> | null = null;

type ServerModule = typeof import('@dr.pogodin/react-native-static-server');

async function loadServerModule(): Promise<ServerModule> {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) throw new Error(NEEDS_DEVELOPMENT_BUILD);
  try {
    return await import('@dr.pogodin/react-native-static-server');
  } catch {
    throw new Error(NEEDS_DEVELOPMENT_BUILD);
  }
}

const ANOTHER_SERVER = 'Another Server instance is active';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a server answers at ORIGIN with the editor: ours, or one left running from before a JavaScript reload. */
async function editorAnswers(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`${ORIGIN}/m/editor/index.html`, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts the server; if the native layer refuses because a server is already running, uses that one when it serves the
 * editor. That happens after a JavaScript reload (r in development, or an over-the-air update): Android keeps the old
 * server running for the whole app process, but the reloaded JavaScript can neither see it nor stop it
 * (getActiveServerId() answers null). It serves the same folder at the same address, so it is as good as a new one.
 */
async function startOrReuse(current: StaticServer, details?: string) {
  try {
    await current.start(details);
  } catch (error) {
    if (await editorAnswers()) return;
    throw error;
  }
}

/**
 * If the server stopped while the app was away (it crashed, or iOS closed it), start it again when the app is back.
 * Its own restart (stopInBackground) reports a failure only to state listeners, so one is always connected.
 */
let restarting = false;
async function recover(module: ServerModule) {
  if (!server || restarting) return;
  restarting = true;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await sleep(400 * (attempt + 1));
      if (!server || server.state === module.STATES.ACTIVE || (await editorAnswers())) break;
      // The library's own restart (iOS) is still under way: look again in a moment.
      if (server.state === module.STATES.STARTING) continue;
      await startOrReuse(server, 'App is back: starting again').catch(() => undefined);
    }
  } finally {
    restarting = false;
  }
}

let watchingAppState = false;

/** Starts the server once (unpacking the editor first, if needed) and gives its origin, "http://127.0.0.1:47321". */
export function startEditorServer(): Promise<string> {
  starting ??= (async () => {
    const module = await loadServerModule();
    await prepareEditorFiles();
    const options = {
      fileDir: decodeURI(wwwRoot().uri.replace(/^file:\/\//, '')),
      hostname: HOST,
      port: PORT,
      // iOS closes the server's port in the background, so it sleeps there and wakes up with the app. Android keeps it
      // working, and its stop-and-start on every trip to the background (a file picker, the share sheet) can fail, as
      // the library's own notes say: there it stays on.
      stopInBackground: Platform.OS === 'ios',
    };
    // On iOS a server that outlived a JavaScript reload is known to the native layer: connect to it.
    const activeId = await module.getActiveServerId();
    server = activeId
      ? new module.default({ ...options, id: activeId, state: module.STATES.ACTIVE })
      : new module.default(options);
    server.addStateListener((state, details, error) => {
      // A refusal because an old server still runs is handled by startOrReuse; anything else is worth seeing.
      if (error && !(details ?? error.message).includes(ANOTHER_SERVER)) console.warn(`Editor server: ${state} (${details ?? error.message})`);
    });
    if (!watchingAppState) {
      watchingAppState = true;
      AppState.addEventListener('change', (state) => {
        if (state === 'active') recover(module);
      });
    }
    if (!activeId) await startOrReuse(server);
    return ORIGIN;
  })().catch((error) => {
    starting = null;
    server = null;
    throw error;
  });
  return starting;
}
