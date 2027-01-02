// Auto Lip Sync in the browser: a sound on the timeline to mouth shapes, frame by frame. The listening is done by
// public/vendor/lipsync/worker.mjs on this computer; the rules are lib/lipsync/speech.ts.
import { loadSound } from "@/lib/audio/player";
import { soundIn, type SceneSound } from "@/lib/audio/sound";
import { isPhoneApp, phoneRequest } from "@/lib/mobile/bridge";
import type { OwnSound } from "./mouth";
import { cutsOf, matchLines, type Cut, type VoiceLine } from "@/lib/smart/voices";
import { align, findLine, fits, FITS, heardUnits, mouthFramesOf, readWords, scriptUnits, stretches, turnsOf, type Heard, type ScriptLine } from "./speech";
import { cutVoice, pitchLine, pitchOf, sizesOf, type VoiceTrack } from "./voice";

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
export type Listened = { heard: Heard; loudness: number[]; pitch: Array<[number, number]>; /** The pitch every 20 ms, in Hz. */ hz: number[] };
/** What was heard of the last sounds, so a changed script does not listen again. */
const kept = new Map<string, Listened>();
/** Where on the timeline (its first frame) and which part of its file a sound plays inside the scene. */
async function placeOf(sound: SceneSound, fps: number, duration: number) {
  const file = sound.assetUrl ? await loadSound(sound.assetUrl) : null;
  if (!file) throw new Error("The sound could not be read.");
  // (Inside a symbol a sound of the scene is heard whole; what the symbol does not show of it is cut off after.)
  if (sound.outer) duration = sound.outer.seconds;
  const from = soundIn(sound), start = Math.round(Math.max(0, Number(sound.startTime || 0) + (sound.outer?.shift || 0)) * fps);
  const seconds = Math.min(file.duration - from, sound.actionDurationMs ? sound.actionDurationMs / 1000 : Infinity, duration - start / fps);
  if (!(seconds > 0.1)) throw new Error("There is no sound inside the scene to listen to.");
  return { file, from, start, seconds };
}

/** Listens to a sound on the timeline, on this computer. */
export async function listenTo({ sound, fps, duration, onStep }: { sound: SceneSound; fps: number; duration: number; onStep: (step: AutoStep) => void }): Promise<Listened> {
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
    const hz = pitchOf(samples, RATE), made = { heard, loudness, hz, pitch: pitchLine(hz) };
    kept.set(key, made);
    if (kept.size > 40) kept.delete(kept.keys().next().value!);
    return made;
  } finally { busy = false; }
}

/** What Auto Lip Sync found for a sound, to be put on a mouth track (lib/lipsync/voice.ts putVoice). `byScript`: the script was used (false: none, or it does not belong to this sound). */
export type AutoResult = VoiceTrack & { byScript: boolean };
export async function shapesFor({ sound, listened, script, fps, own }: { sound: SceneSound; listened: Listened; script: string; fps: number; own: OwnSound[] }): Promise<AutoResult> {
  const { words, vocab } = await readLists(), { heard, loudness, pitch } = listened;
  const timed = script.trim() ? align(heard, scriptUnits(script, words), vocab) : [], byScript = fits(timed) >= FITS;
  const frames = mouthFramesOf(byScript ? timed : heardUnits(heard, vocab), loudness, fps, own);
  return { ...onTimeline({ frames, sizes: sizesOf(frames, loudness, own), pitch }, sound, fps), byScript };
}
/** A clip's shapes at the sound's place on the timeline (inside a symbol: what of them is heard there). */
function onTimeline(clip: Omit<VoiceTrack, "start">, sound: SceneSound, fps: number): VoiceTrack {
  const voice = { ...clip, start: Math.round((sound.outer ? Number(sound.startTime) : Math.max(0, Number(sound.startTime || 0))) * fps) };
  const shown = sound.outer ? cutVoice(voice, Math.round(sound.outer.until * fps), fps) : voice;
  if (!shown.frames.length) throw new Error("This sound is not heard while the symbol shows.");
  return shown;
}
/** One sound in which several people speak the `lines` in turn: gives the shapes of the lines marked `mine`, lips closed through the others'. Null: the lines are not what is said. */
export async function conversationIn({ sound, listened, lines, fps }: { sound: SceneSound; listened: Listened; lines: ScriptLine[]; fps: number }): Promise<((mine: boolean[], own: OwnSound[]) => AutoResult) | null> {
  const { words, vocab } = await readLists(), { heard, loudness, hz } = listened, said = turnsOf(heard, lines, words, vocab);
  if (!said) return null;
  return (mine, own) => {
    const parts = stretches(said.turns, mine), within = (at: number, rate: number) => parts.some(([from, to]) => at >= Math.round(from * rate) && at < Math.round(to * rate));
    // (On whole frames, as the shapes are: else the first frame of a line falls to who spoke before.)
    const frames = mouthFramesOf(said.timed, loudness, fps, own).map((shape, f) => (within(f, fps) ? shape : "Neutral"));
    // (Each voice's own usual pitch and loudness.)
    return { ...onTimeline({ frames, sizes: sizesOf(frames, loudness, own), pitch: pitchLine(hz.map((one, t) => (within(t, 50) ? one : 0))) }, sound, fps), byScript: true };
  };
}
/** A whole recording from its file, before it is on a timeline. */
export const listenToFile = (url: string, fps: number, onStep: (step: AutoStep) => void) => listenTo({ sound: { id: url, type: "audio", name: "", x: 0, y: 0, scale: 1, assetUrl: url }, fps, duration: Infinity, onStep });
/** What was heard between two frames of a recording. */
export function partOf({ heard, loudness, hz }: Listened, from: number, to: number, fps: number): Listened {
  let a = 0, b = heard.count;
  while (a < b && heard.times[a] < from / fps) a += 1;
  while (b > a && heard.times[b - 1] >= to / fps) b -= 1;
  const part = hz.slice(Math.round((from / fps) * 50), Math.round((to / fps) * 50));
  return { heard: { logp: heard.logp.subarray(a * heard.size, b * heard.size), size: heard.size, count: b - a, times: heard.times.slice(a, b).map((at) => at - from / fps) }, loudness: loudness.slice(from, to), hz: part, pitch: pitchLine(part) };
}
/** Where the lines of a script are in the recordings (Storyboard): for each line its recording and its cut; null: not heard. */
export async function voicesIn(recordings: Listened[], lines: VoiceLine[], fps: number): Promise<Array<(Cut & { file: number }) | null>> {
  const { words, vocab } = await readLists(), out: Array<(Cut & { file: number }) | null> = lines.map(() => null), taken = new Set<number>();
  recordings.forEach(({ heard, loudness }, file) => {
    const found = matchLines(heard, lines, words, vocab, taken);
    if (found) cutsOf(found.turns, loudness, fps).forEach((cut, i) => { if (cut) { out[found.from + i] = { ...cut, file }; taken.add(found.from + i); } });
  });
  return out;
}
/** The line(s) of a whole script spoken in a sound. */
export async function lineFor(listened: Listened, lines: ScriptLine[], after = 0) {
  const { words, vocab } = await readLists();
  return findLine(listened.heard, lines, words, vocab, after);
}
