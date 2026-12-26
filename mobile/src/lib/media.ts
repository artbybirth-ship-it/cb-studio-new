/**
 * The folder the app's local server serves (src/editor/editor-server.ts):
 *   <documents>/www/          the editor (unpacked from assets/editor/editor.zip, src/editor/editor-files.ts)
 *   <documents>/www/media/    pictures, sounds and thumbnails, at /media/... like the desktop app (saveMediaFile)
 */
import { Directory, File, Paths } from 'expo-file-system';

export function wwwRoot() {
  return new Directory(Paths.document, 'www');
}

export function mediaRoot() {
  return new Directory(wwwRoot(), 'media');
}

/** Saves bytes under www/media and returns the editor's URL for them ("/media/<relative>"). */
export async function saveMediaFile(relative: string, bytes: Uint8Array): Promise<string> {
  const parts = relative.split('/').filter((part) => part && part !== '..' && part !== '.');
  const name = parts.pop();
  if (!name) throw new Error('bad media path');
  const dir = new Directory(mediaRoot(), ...parts);
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name);
  await file.write(bytes);
  return `/media/${[...parts, name].join('/')}`;
}

/** The file on the phone for a "/media/..." URL (its ?v= part dropped), for screens outside the editor. */
export function mediaFileUri(url: string): string | null {
  const match = /^\/media\/([^?#]+)/.exec(url);
  if (!match) return null;
  const parts = decodeURIComponent(match[1]).split('/').filter((part) => part && part !== '..');
  return new File(mediaRoot(), ...parts).uri;
}

export function deleteMediaFile(url: string) {
  const uri = mediaFileUri(url);
  if (!uri) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}
