/**
 * Auto Lip Sync's speech model (318 MB): downloaded once, checked, and kept in <documents>/www/api/lipsync/model, the
 * address the editor's worker asks for (frontend/public/vendor/lipsync/worker.mjs), so the app's local server gives it.
 * The same file, size and sources as the desktop app's (frontend/lib/server/speechModel.ts).
 */
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Directory, File } from 'expo-file-system';

import { wwwRoot } from '@/lib/media';

const MODEL_SIZE = 317712852;
const MODEL_SHA256 = '3d1479b5c70836645a4310902479f7f7e8bbc8c16c58745d918804f4f6f9d120';
const SOURCES = [
  'http://122.180.242.125:3000/api/lipsync/model?have=1',
  'https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX/resolve/c69750f5043e5e1f8a71ab95dd3b98338c280c92/onnx/model_quantized.onnx',
];
const AWAKE = 'speech-model';

export type SpeechModelState = { ready: true } | { done: number; total: number } | { error: string };

let job: { done: number; error: string | null; running: boolean } | null = null;

const folder = () => new Directory(wwwRoot(), 'api', 'lipsync');
const plainPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ''));

async function download(current: NonNullable<typeof job>) {
  // Native code, as the local server is: loaded only when needed.
  const fs = await import('@dr.pogodin/react-native-fs');
  folder().create({ intermediates: true, idempotent: true });
  const part = new File(folder(), 'model.part');
  for (const fromUrl of SOURCES) {
    try {
      current.done = 0;
      const { promise } = fs.downloadFile({
        fromUrl,
        toFile: plainPath(part.uri),
        connectionTimeout: 10_000,
        readTimeout: 30_000,
        progressInterval: 500,
        progress: (at) => { current.done = at.bytesWritten; },
      });
      const result = await promise;
      if (result.statusCode !== 200 || part.size !== MODEL_SIZE) continue;
      if ((await fs.hash(plainPath(part.uri), 'sha256')).toLowerCase() !== MODEL_SHA256) continue;
      part.move(new File(folder(), 'model'));
      return true;
    } catch {
      // Not reachable: the next source.
    } finally {
      const left = new File(folder(), 'model.part');
      if (left.exists) left.delete();
    }
  }
  return false;
}

/** Starts the download unless the model is here or that is going on. A failure is told once, then the next ask tries again. */
export async function prepareSpeechModel(): Promise<SpeechModelState> {
  const model = new File(folder(), 'model');
  if (model.exists && model.size === MODEL_SIZE) return { ready: true };
  if (job?.error) {
    const { error } = job;
    job = null;
    return { error };
  }
  if (!job?.running) {
    const current = { done: 0, error: null as string | null, running: true };
    job = current;
    void (async () => {
      activateKeepAwakeAsync(AWAKE).catch(() => undefined);
      const got = await download(current).catch(() => false);
      deactivateKeepAwake(AWAKE).catch(() => undefined);
      current.running = false;
      if (!got) current.error = 'The speech model could not be downloaded. Check the internet connection and free space (about 320 MB) and try again; it is needed this one time.';
    })();
  }
  return { done: job.done, total: MODEL_SIZE };
}
