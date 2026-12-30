/**
 * Puts the editor on the phone. The app carries the editor as one file, assets/editor/editor.zip (made by
 * `npm run build:editor`, scripts/build-editor.mjs). The first time, and after each app update that brings a new editor,
 * it is unpacked into <documents>/www, which the local server serves. www/media (the person's pictures) is never touched.
 */
import { Asset } from 'expo-asset';
import { Directory, File } from 'expo-file-system';
import { unzipSync } from 'fflate';

import editorInfo from '@/assets/editor/editor-version.json';
import { mediaRoot, wwwRoot } from '@/lib/media';

const VERSION_FILE = '.editor-version';

function installedVersion(): string | null {
  const file = new File(wwwRoot(), VERSION_FILE);
  return file.exists ? file.textSync().trim() : null;
}

let preparing: Promise<void> | null = null;

/** Makes sure www holds this app's editor. Quick when it is already there. */
export function prepareEditorFiles(): Promise<void> {
  preparing ??= unpack().catch((error) => {
    preparing = null;
    throw error;
  });
  return preparing;
}

async function unpack() {
  const www = wwwRoot();
  www.create({ intermediates: true, idempotent: true });
  mediaRoot().create({ intermediates: true, idempotent: true });
  if (installedVersion() === editorInfo.version) return;

  // Remove the old editor, keeping the person's media and Auto Lip Sync's speech model (api/).
  for (const entry of www.list()) {
    if (entry.name === 'media' || entry.name === 'api') continue;
    entry.delete();
  }

  const asset = Asset.fromModule(require('@/assets/editor/editor.zip'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('The editor could not be read from the app');
  const files = unzipSync(await new File(asset.localUri).bytes());

  for (const [path, bytes] of Object.entries(files)) {
    if (path.endsWith('/')) continue; // a folder entry
    const parts = path.split('/').filter((part) => part && part !== '..' && part !== '.');
    const name = parts.pop();
    if (!name || parts[0] === 'media') continue;
    const dir = new Directory(www, ...parts);
    dir.create({ intermediates: true, idempotent: true });
    await new File(dir, name).write(bytes);
  }

  // Written last: if unpacking stops half-way, the next start unpacks again.
  await new File(www, VERSION_FILE).write(editorInfo.version);
}
