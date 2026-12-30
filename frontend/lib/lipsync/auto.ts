// Auto Lip Sync in the browser: a sound on the timeline to mouth shapes, frame by frame. The listening is done by
// public/vendor/lipsync/worker.mjs on this computer; the rules are lib/lipsync/speech.ts.
import { loadSound } from "@/lib/audio/player";
import { soundIn } from "@/lib/audio/sound";
import { isPhoneApp, phoneRequest } from "@/lib/mobile/bridge";
import type { EditorObject } from "@/types";
import type { OwnSound } from "./mouth";
import { align, findLine, fits, FITS, heardUnits, mouthFramesOf, readWords, scriptUnits, type Heard, type ScriptLine } from "./speech";
import { pitchLine, pitchOf, sizesOf, type VoiceTrack } from "./voice";

const RATE = 16000, FOLDER = "/vendor/lipsync/";
export type AutoStep = { step: "download" | "load" | "listen"; done: number; total: number };
type Piece = { logp: Float32Array; count: number; size: number };

let worker: Worker | null = null, resting = 0, busy = false;
let lists: Promise<{ words: Map<string, string>; vocab: Record<string, number> }> | null = null;
const readLists = () => {
  lists ||= Promise.all([fetch(`${FOLDER}words.txt`).then((r) => (r.ok ? r.text() : Promise.reject(new Error("words")))), fetch(`${FOLDER}vocab.json`).then((r) => r.json())])
    .then(([text, vocab]) => ({ words: readWords(text), vocab }))
    .catch(() => { lists = null; throw new Error("Auto Lip Sync's word list could not be read."); });
  return lists;
};

/** On the phone the app downloads the speech model (the first time only) and puts it where the worker asks for it. */
async function phoneModel(onStep: (step: AutoStep) => void) {
  for (;;) {
    const reply = await phoneRequest("/api/lipsync/model/prepare", { method: "POST" });
    const body = reply.body as { ready?: boolean; done?: number; total?: number; detail?: string } | undefined;
    if (reply.status !== 200) throw new Error(body?.detail || "The speech model could not be loaded.");
    if (body?.ready) return;
    onStep({ step: "download", done: body?.done || 0, total: body?.total || 0 });
    await new Promise((ok) => window.setTimeout(ok, 700));
  }
}

function listen(pieces: Float32Array[], onStep: (step: AutoStep) => void): Promise<Piece[]> {
  window.clearTimeout(resting);
  worker ||= new Worker(`${FOLDER}worker.mjs`, { type: "module" });
  const mine = worker;
  return new Promise<Piece[]>((ok, no) => {
    const fail = (message: string) => { mine.terminate(); if (worker === mine) worker = null; no(new Error(message)); };
    mine.onmessage = ({ data }) => {
      if (data.step) onStep(data);
      else if (data.error) fail(data.error);
      else { ok(data.heard); resting = window.setTimeout(() => { mine.terminate(); if (worker === mine) worker = null; }, 90_000); } // the model's memory is given back
    };
    mine.onerror = () => fail("Auto Lip Sync could not start on this computer.");
    mine.postMessage({ pieces });
  });
}

/** Cuts a long sound at its quietest places, 8 to 14 seconds apart: the model hears short stretches best, and needs less memory. */
export function cutPlaces(samples: Float32Array): number[] {
  const cuts = [0], step = RATE / 20;
  while (samples.length - cuts[cuts.length - 1] > 15 * RATE) {
    const from = cuts[cuts.length - 1];
    let best = from + 14 * RATE, least = Infinity;
    for (let at = from + 8 * RATE; at < from + 14 * RATE && at + step < samples.length; at += step) {
      let sum = 0;
      for (let i = at; i < at + step; i += 1) sum += samples[i] * samples[i];
      if (sum < least) { least = sum; best = at + step / 2; }
    }
    cuts.push(best);
  }
  return [...cuts, samples.length];
}

/** A sound as heard: the likeliest sounds, how loud each frame is and the voice's rise and fall. */
export type Listened = { heard: Heard; loudness: number[]; pitch: Array<[number, number]> };
/** What was heard of the last sounds, so a changed script does not listen again. */
const kept = new Map<string, Listened>();
/** Where on the timeline (its first frame) and which part of its file a sound plays inside the scene. */
async function placeOf(sound: EditorObject, fps: number, duration: number) {
  const file = sound.assetUrl ? await loadSound(sound.assetUrl) : null;
  if (!file) throw new Error("The sound could not be read.");
  const from = soundIn(sound), start = Math.round(Math.max(0, Number(sound.startTime || 0)) * fps);
  const seconds = Math.min(file.duration - from, sound.actionDurationMs ? sound.actionDurationMs / 1000 : Infinity, duration - start / fps);
  if (!(seconds > 0.1)) throw new Error("There is no sound inside the scene to listen to.");
  return { file, from, start, seconds };
}

/** Listens to a sound on the timeline, on this computer. */
export async function listenTo({ sound, fps, duration, onStep }: { sound: EditorObject; fps: number; duration: number; onStep: (step: AutoStep) => void }): Promise<Listened> {
  if (busy) throw new Error("Auto Lip Sync is still working on another sound.");
  busy = true;
  try {
    onStep({ step: "load", done: 0, total: 0 });
    const { file, from, seconds } = await placeOf(sound, fps, duration), key = [sound.assetUrl, from.toFixed(3), seconds.toFixed(3), fps].join("|");
    const had = kept.get(key);
    if (had) return had;
    const context = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE), source = context.createBufferSource();
    source.buffer = file.buffer; source.connect(context.destination); source.start(0, from, seconds);
    const samples = (await context.startRendering()).getChannelData(0);

    const cuts = cutPlaces(samples);
    const pieces = cuts.slice(1).map((to, i) => samples.slice(cuts[i], to)).map((one) => {
      if (one.length >= RATE / 2) return one;
      const long = new Float32Array(RATE / 2); long.set(one); return long; // too short to hear: silence after it
    });
    if (isPhoneApp()) await phoneModel(onStep);
    const got = await listen(pieces, onStep);
    const count = got.reduce((n, one) => n + one.count, 0), size = got[0].size;
    const heard: Heard = { logp: new Float32Array(count * size), size, count, times: new Float64Array(count) };
    let row = 0;
    got.forEach((one, i) => { heard.logp.set(one.logp, row * size); for (let t = 0; t < one.count; t += 1) heard.times[row + t] = cuts[i] / RATE + t * 0.02; row += one.count; });

    const loudness = Array.from({ length: Math.max(1, Math.ceil(seconds * fps - 0.01)) }, (_, f) => {
      const a = Math.floor((f * RATE) / fps), b = Math.min(samples.length, Math.floor(((f + 1) * RATE) / fps));
      let sum = 0;
      for (let i = a; i < b; i += 1) sum += samples[i] * samples[i];
      return b > a ? Math.sqrt(sum / (b - a)) : 0;
    });
    const made = { heard, loudness, pitch: pitchLine(pitchOf(samples, RATE)) };
    kept.set(key, made);
    if (kept.size > 40) kept.delete(kept.keys().next().value!);
    return made;
  } finally { busy = false; }
}

/** What Auto Lip Sync found for a sound, to be put on a mouth track (lib/lipsync/voice.ts putVoice). `byScript`: the script was used (false: none, or it does not belong to this sound). */
export type AutoResult = VoiceTrack & { byScript: boolean };
export async function shapesFor({ sound, listened, script, fps, own }: { sound: EditorObject; listened: Listened; script: string; fps: number; own: OwnSound[] }): Promise<AutoResult> {
  const { words, vocab } = await readLists(), { heard, loudness, pitch } = listened;
  const timed = script.trim() ? align(heard, scriptUnits(script, words), vocab) : [], byScript = fits(timed) >= FITS;
  const frames = mouthFramesOf(byScript ? timed : heardUnits(heard, vocab), loudness, fps, own);
  return { frames, sizes: sizesOf(frames, loudness, own), pitch, start: Math.round(Math.max(0, Number(sound.startTime || 0)) * fps), byScript };
}
/** The line(s) of a whole script spoken in a sound. */
export async function lineFor(listened: Listened, lines: ScriptLine[]) {
  const { words, vocab } = await readLists();
  return findLine(listened.heard, lines, words, vocab);
}

export async function autoLipSync({ sound, script, fps, duration, own, onStep }: {
  sound: EditorObject; script: string; fps: number; duration: number; own: OwnSound[]; onStep: (step: AutoStep) => void;
}): Promise<AutoResult> {
  return shapesFor({ sound, listened: await listenTo({ sound, fps, duration, onStep }), script, fps, own });
}
