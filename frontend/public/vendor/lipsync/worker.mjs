// Auto Lip Sync's listener: loads the speech model once and says, for a stretch of sound (16 kHz), how likely each speech sound is every
// 20 ms. Runs in its own thread, on this computer only. ort.*: ONNX Runtime Web 1.31.1 (MIT); see LICENSES.txt.
import * as ort from "./ort.wasm.min.mjs";

const SIZE = 317712852, URL_ = "/api/lipsync/model";
const local = /^(localhost|127\.|\[::1\])/.test(self.location.hostname);
const tell = (step, done = 0, total = 0) => postMessage({ step, done, total });

// On another computer's CB Studio (the CB server in a browser) the model is kept in this browser, not sent again each time.
const store = () => new Promise((ok, no) => {
  const open = indexedDB.open("cb-lipsync", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("model");
  open.onsuccess = () => ok(open.result); open.onerror = () => no(open.error);
});
const asked = (request) => new Promise((ok, no) => { request.onsuccess = () => ok(request.result); request.onerror = () => no(request.error); });
async function kept() {
  try { const db = await store(); const blob = await asked(db.transaction("model").objectStore("model").get("v1")); db.close(); return blob?.size === SIZE ? new Uint8Array(await blob.arrayBuffer()) : null; } catch { return null; }
}
async function keep(bytes) {
  try { const db = await store(); await asked(db.transaction("model", "readwrite").objectStore("model").put(new Blob([bytes]), "v1")); db.close(); } catch { /* no room: sent again next time */ }
}

async function modelBytes() {
  const here = local ? null : await kept();
  if (here) return here;
  for (;;) {
    const res = await fetch(URL_, { cache: "no-store" });
    if (res.status === 202) { const { done, total } = await res.json(); tell("download", done, total); await new Promise((ok) => setTimeout(ok, 700)); continue; }
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "The speech model could not be loaded.");
    const bytes = new Uint8Array(SIZE), reader = res.body.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > SIZE) throw new Error("The speech model is damaged.");
      bytes.set(value, at); at += value.length;
      if (!local) tell("download", at, SIZE);
    }
    if (at !== SIZE) throw new Error("The speech model did not arrive whole. Try again.");
    if (!local) await keep(bytes);
    return bytes;
  }
}

let session = null;
async function ready() {
  if (session) return session;
  // Several cores where the app allows it (the desktop app); a browser gets one.
  ort.env.wasm.numThreads = typeof SharedArrayBuffer === "undefined" ? 1 : Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  ort.env.wasm.wasmPaths = new URL("./", import.meta.url).href;
  tell("load");
  const bytes = await modelBytes();
  tell("load");
  session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
  return session;
}

/** Log likelihoods of one stretch. */
async function listen(model, samples) {
  let mean = 0; for (const v of samples) mean += v; mean /= samples.length;
  let spread = 0; for (const v of samples) spread += (v - mean) ** 2; spread = Math.sqrt(spread / samples.length) + 1e-7;
  const input = samples.map((v) => (v - mean) / spread);
  const out = (await model.run({ [model.inputNames[0]]: new ort.Tensor("float32", input, [1, input.length]) }))[model.outputNames[0]];
  const [, count, size] = out.dims, logp = new Float32Array(count * size);
  for (let t = 0; t < count; t += 1) {
    let top = -Infinity, sum = 0;
    for (let i = 0; i < size; i += 1) top = Math.max(top, out.data[t * size + i]);
    for (let i = 0; i < size; i += 1) sum += Math.exp(out.data[t * size + i] - top);
    const all = top + Math.log(sum);
    for (let i = 0; i < size; i += 1) logp[t * size + i] = out.data[t * size + i] - all;
  }
  return { logp, count, size };
}

onmessage = async ({ data: { pieces } }) => {
  try {
    const model = await ready(), heard = [];
    for (let i = 0; i < pieces.length; i += 1) { tell("listen", i, pieces.length); heard.push(await listen(model, pieces[i])); }
    postMessage({ heard, threads: ort.env.wasm.numThreads }, heard.map((one) => one.logp.buffer));
  } catch (error) { postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
