/**
 * A finished export arriving from the editor (src/editor/phone-view.ts sends it in pieces), written to the app's cache,
 * then saved to the phone's Gallery or shared (docs/APP_PLAN.md Step 6).
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Album, Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export type ExportMessage =
  | { type: 'export'; step: 'start'; id: number; name: string; mime: string; size: number }
  | { type: 'export'; step: 'piece'; id: number; data: string }
  | { type: 'export'; step: 'end'; id: number }
  | { type: 'export'; step: 'fail'; id: number; reason: string }
  | { type: 'export'; step: 'busy'; on: boolean };

export type ExportedFile = { uri: string; name: string; mime: string; size: number };

/** The Gallery album exports are saved in. */
const ALBUM = 'CharacterBazaar Studio';

const exportsFolder = () => new Directory(Paths.cache, 'exports');

/** A file name the phone accepts. */
function cleanName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return clean || 'Export';
}

/**
 * Takes the editor's export messages one after another; calls onReady with the written file, or onFail. Pieces are
 * written in order, each after the one before.
 */
export function createExportReceiver(handlers: { onReady: (file: ExportedFile) => void; onFail: (reason: string) => void }) {
  const jobs = new Map<number, { file: File; name: string; mime: string; size: number; queue: Promise<void>; failed: boolean }>();
  const fail = (id: number, reason: string) => {
    const job = jobs.get(id);
    if (job?.failed) return;
    if (job) job.failed = true;
    handlers.onFail(reason);
  };
  return (message: Exclude<ExportMessage, { step: 'busy' }>) => {
    if (message.step === 'start') {
      // Only the latest export is kept: the ones before are already saved or shared.
      const folder = exportsFolder();
      try {
        if (folder.exists) folder.delete();
        folder.create({ intermediates: true });
        const file = new File(folder, cleanName(message.name));
        file.create();
        jobs.set(message.id, { file, name: file.name, mime: message.mime, size: message.size, queue: Promise.resolve(), failed: false });
      } catch (error) {
        fail(message.id, error instanceof Error ? error.message : String(error));
      }
      return;
    }
    if (message.step === 'fail') {
      fail(message.id, message.reason);
      return;
    }
    const job = jobs.get(message.id);
    if (!job) return;
    if (message.step === 'piece') {
      job.queue = job.queue.then(() => (job.failed ? undefined : job.file.write(message.data, { encoding: 'base64', append: true })));
      job.queue.catch((error) => fail(message.id, error instanceof Error ? error.message : String(error)));
      return;
    }
    // end
    job.queue.then(
      () => {
        jobs.delete(message.id);
        if (job.failed) return;
        handlers.onReady({ uri: job.file.uri, name: job.name, mime: job.mime || mimeOf(job.name), size: job.file.size ?? job.size });
      },
      () => jobs.delete(message.id),
    );
  };
}

function mimeOf(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase();
  if (extension === 'mp4') return 'video/mp4';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'png') return 'image/png';
  return 'image/jpeg';
}

/** Saves the file in the Gallery, in the app's album (on Android: Movies or Pictures › CharacterBazaar Studio). */
export async function saveToGallery(file: ExportedFile): Promise<void> {
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) throw new Error('Allow CharacterBazaar Studio to save to your photos in the phone’s Settings, then try again.');
  if (Platform.OS === 'android') {
    // An album on Android is a folder: adding to it again puts the file in the same folder.
    await Album.create(ALBUM, [file.uri]);
    return;
  }
  await Asset.create(file.uri);
}

/** Opens the phone's share sheet (WhatsApp, Instagram, Drive…) for the file. */
export async function shareFile(file: ExportedFile): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone.');
  await Sharing.shareAsync(file.uri, { mimeType: file.mime, dialogTitle: file.name });
}

/** "1.4 MB" */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
