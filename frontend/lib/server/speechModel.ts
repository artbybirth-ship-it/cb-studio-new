import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { localMediaRoot } from "./localStore";

/**
 * Auto Lip Sync's speech model (wav2vec2-lv-60-espeak-cv-ft, int8, Apache-2.0; 318 MB): fetched once, from the CB server if it has it, else from
 * where it is published, checked, and kept in the media folder (lipsync/). After that no network is used. Same answers as Django's
 * backend/projects/speech_model.py.
 */
export const MODEL_SIZE = 317712852;
const MODEL_SHA256 = "3d1479b5c70836645a4310902479f7f7e8bbc8c16c58745d918804f4f6f9d120";
const SOURCES = [
  process.env.CB_LIPSYNC_MODEL_URL || "http://122.180.242.125:3000/api/lipsync/model?have=1",
  "https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX/resolve/c69750f5043e5e1f8a71ab95dd3b98338c280c92/onnx/model_quantized.onnx",
];
const file = () => path.join(localMediaRoot(), "lipsync", "speech-model.onnx");

type Job = { done: number; error: string | null; running: boolean };
const shared = globalThis as typeof globalThis & { __cbSpeechModel?: Job };

export async function haveModel(): Promise<boolean> {
  try { return (await fs.stat(file())).size === MODEL_SIZE; } catch { return false; }
}
export const modelStream = () => Readable.toWeb(createReadStream(file(), { highWaterMark: 1 << 20 })) as ReadableStream<Uint8Array>;

async function fetchFrom(url: string, job: Job) {
  const stop = new AbortController();
  // Given up when nothing comes for a while.
  let timer = setTimeout(() => stop.abort(), 10_000);
  const part = `${file()}.${process.pid}.part`;
  try {
    const res = await fetch(url, { signal: stop.signal, cache: "no-store" });
    if (res.status !== 200 || !res.body || Number(res.headers.get("content-length")) !== MODEL_SIZE) { stop.abort(); return false; }
    await fs.mkdir(path.dirname(part), { recursive: true });
    const hash = createHash("sha256");
    job.done = 0;
    const watch = new Transform({ transform(chunk: Buffer, _encoding, next) {
      clearTimeout(timer); timer = setTimeout(() => stop.abort(), 30_000);
      hash.update(chunk); job.done += chunk.length; next(null, chunk);
    } });
    await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), watch, createWriteStream(part), { signal: stop.signal });
    if (hash.digest("hex") !== MODEL_SHA256) return false;
    await fs.rename(part, file());
    return true;
  } catch { return false; } finally { clearTimeout(timer); await fs.rm(part, { force: true }).catch(() => undefined); }
}

/** Starts fetching the model unless that is going on; says how far it is. A failure is told once, then the next ask tries again. */
export function fetchModel(): { done: number; total: number } | { error: string } {
  const now = shared.__cbSpeechModel;
  if (now?.error) { shared.__cbSpeechModel = undefined; return { error: now.error }; }
  if (!now?.running) {
    const job: Job = { done: 0, error: null, running: true };
    shared.__cbSpeechModel = job;
    void (async () => {
      for (const url of SOURCES) if (await fetchFrom(url, job)) { job.running = false; return; }
      job.running = false;
      job.error = "The speech model could not be downloaded. Check the internet connection and try again; it is needed this one time.";
    })();
    return { done: 0, total: MODEL_SIZE };
  }
  return { done: now.done, total: MODEL_SIZE };
}
