// What the scene's sounds play, and when (Animate's Sound settings). One rule for playback, scrubbing and
// export; the server's export holds the same rule in Python (backend/projects/sound.py): change both.
import type { EditorObject } from "@/types";

export type SoundSync = "stream" | "event" | "start" | "stop";
export type SoundEffect = "none" | "left" | "right" | "left-to-right" | "right-to-left" | "fade-in" | "fade-out" | "custom";
/** A point of the volume envelope: [time, left 0…1, right 0…1]. */
export type EnvelopePoint = [number, number, number];
/** One stretch of one sound: it starts at `at` (scene seconds), plays `length` seconds of the file from `offset`. */
export type SoundPiece = { id: string; url: string; at: number; offset: number; length: number; points: EnvelopePoint[] };

/** A sound of the main scene seen from inside a symbol: `startTime` counts from the symbol's first frame, which stands at `outer.shift` on
 *  the scene (`outer.seconds` long); `outer.until`: where the symbol ends, in its own time. Never saved. */
export type SceneSound = EditorObject & { outer?: { shift: number; seconds: number; until: number } };

export const SOUND_SYNCS: Array<[SoundSync, string]> = [["stream", "Stream"], ["event", "Event"], ["start", "Start"], ["stop", "Stop"]];
export const SOUND_EFFECTS: Array<[SoundEffect, string]> = [
  ["none", "None"], ["left", "Left Channel"], ["right", "Right Channel"], ["left-to-right", "Fade Left to Right"],
  ["right-to-left", "Fade Right to Left"], ["fade-in", "Fade In"], ["fade-out", "Fade Out"], ["custom", "Custom"],
];

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const syncOf = (o: EditorObject): SoundSync => o.audioSync || "stream";
export const soundIn = (o: EditorObject) => Math.max(0, Number(o.audioInMs) || 0) / 1000;

/** The envelope's two gains at time `t`, straight lines between the points. */
export function gainsAt(points: EnvelopePoint[], t: number): [number, number] {
  if (!points.length) return [1, 1];
  if (t <= points[0][0]) return [points[0][1], points[0][2]];
  for (let i = 1; i < points.length; i += 1) {
    const [t1, l1, r1] = points[i];
    if (t > t1) continue;
    const [t0, l0, r0] = points[i - 1];
    const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
    return [l0 + (l1 - l0) * k, r0 + (r1 - r0) * k];
  }
  const last = points[points.length - 1];
  return [last[1], last[2]];
}

/** A built-in effect over `length` seconds of playing. */
export function effectPoints(effect: SoundEffect, length: number): EnvelopePoint[] {
  const ramp = Math.min(1, length / 2);
  switch (effect) {
    case "left": return [[0, 1, 0]];
    case "right": return [[0, 0, 1]];
    case "left-to-right": return [[0, 1, 0], [length, 0, 1]];
    case "right-to-left": return [[0, 0, 1], [length, 1, 0]];
    case "fade-in": return [[0, 0, 0], [ramp, 1, 1]];
    case "fade-out": return [[Math.max(0, length - ramp), 1, 1], [length, 0, 0]];
    default: return [];
  }
}

/** The points between `from` and `to`, ends included, counted from `from`. */
function cut(points: EnvelopePoint[], from: number, to: number): EnvelopePoint[] {
  const at = (t: number): EnvelopePoint => [t - from, ...gainsAt(points, t)];
  return [at(from), ...points.filter(([t]) => t > from && t < to).map(([t, l, r]): EnvelopePoint => [t - from, l, r]), at(to)];
}

/**
 * Every piece a scene plays. `duration`: the scene's length; `lengthOf`: a sound file's length in seconds (0: not known).
 * Stream stays inside its span on the timeline. Event plays to its own end whatever the span. Start is an Event
 * that stays quiet while the same file is already sounding. Stop silences the same file from its frame on.
 */
export function soundPlan(objects: EditorObject[], duration: number, lengthOf: (url: string) => number): SoundPiece[] {
  const sounds = objects.filter((o) => o.type === "audio" && o.assetUrl)
    .map((o, order) => ({ o, order, at: Math.max(0, Number(o.startTime) || 0) }))
    .sort((a, b) => a.at - b.at || a.order - b.order);
  let pieces: SoundPiece[] = [];
  for (const { o, at } of sounds) {
    const url = o.assetUrl!, sync = syncOf(o);
    if (sync === "stop") {
      pieces = pieces.flatMap((p) => {
        if (p.url !== url || p.at + p.length <= at) return [p];
        const length = at - p.at;
        return length > 0.001 ? [{ ...p, length, points: cut(p.points, 0, length) }] : [];
      });
      continue;
    }
    if (sync === "start" && pieces.some((p) => p.url === url && p.at <= at && p.at + p.length > at + 0.001)) continue;
    const file = lengthOf(url);
    const inS = file > 0 ? Math.min(soundIn(o), Math.max(0, file - 0.01)) : soundIn(o);
    const one = file > 0 ? file - inS : duration;
    const repeat = Math.round(Number(o.audioRepeat ?? 1)); // 0: loop
    let total = Math.min(Math.max(0, duration - at), repeat <= 0 ? duration : one * repeat);
    if (sync === "stream" && o.actionDurationMs) total = Math.min(total, Math.max(0.001, o.actionDurationMs / 1000));
    if (total <= 0.001) continue;
    const effect = o.audioEffect || "none";
    const volume = clamp(o.volume == null ? 1 : Number(o.volume), 0, 4);
    const custom = (o.audioEnvelope || []).map(([ms, l, r]): EnvelopePoint => [ms / 1000 - inS, l, r]);
    const whole = effect === "custom" ? [] : effectPoints(effect, total);
    for (let start = 0; start < total - 0.001; start += one) {
      const length = Math.min(one, total - start);
      // A custom envelope belongs to the file (each repeat hears it again); an effect runs over the whole sound.
      const points = effect === "custom" ? cut(custom, 0, length) : cut(whole, start, start + length);
      pieces.push({ id: o.id, url, at: at + start, offset: inS, length, points: points.map(([t, l, r]): EnvelopePoint => [t, l * volume, r * volume]) });
    }
  }
  return pieces;
}

/** The scene's sounds as heard inside a symbol (lib/sceneSymbols soundsInside), in the symbol's time. */
export const soundPlanInside = (sounds: SceneSound[], lengthOf: (url: string) => number): SoundPiece[] => {
  const outer = sounds[0]?.outer;
  if (!outer) return [];
  return soundPlan(sounds.map((o) => ({ ...o, startTime: Number(o.startTime) + outer.shift })), outer.seconds, lengthOf).map((piece) => ({ ...piece, at: piece.at - outer.shift }));
};

/** A sound's envelope as points in the file's milliseconds, so editing starts from what is heard now. */
export function envelopeOfEffect(o: EditorObject, fileSeconds: number): EnvelopePoint[] {
  if ((o.audioEffect || "none") === "custom") return (o.audioEnvelope || []).map((p): EnvelopePoint => [...p]);
  const inS = soundIn(o);
  const rest = Math.max(0.01, fileSeconds - inS);
  const length = o.actionDurationMs ? Math.min(rest, o.actionDurationMs / 1000) : rest;
  return effectPoints(o.audioEffect || "none", length).map(([t, l, r]): EnvelopePoint => [Math.round((t + inS) * 1000), l, r]);
}

/**
 * Split Audio: the sound cut in two at `time` (scene seconds); null when `time` is not inside it. Only a Stream
 * sound that plays once can be cut. A fade is turned into points first, so neither half starts a fade of its own.
 */
export function splitSound(o: EditorObject, time: number, duration: number, fileSeconds: number, newId: string): [EditorObject, EditorObject] | null {
  if (o.type !== "audio" || syncOf(o) !== "stream" || Math.round(Number(o.audioRepeat ?? 1)) !== 1) return null;
  const start = Math.max(0, Number(o.startTime) || 0);
  const end = start + (o.actionDurationMs ? o.actionDurationMs / 1000 : Math.max(0, duration - start));
  if (time <= start + 0.001 || time >= end - 0.001) return null;
  const effect = o.audioEffect || "none";
  const envelope = effect === "fade-in" || effect === "fade-out" || effect === "left-to-right" || effect === "right-to-left"
    ? { audioEffect: "custom" as const, audioEnvelope: envelopeOfEffect(o, fileSeconds || end - start + soundIn(o)) } : {};
  return [
    { ...o, ...envelope, actionDurationMs: (time - start) * 1000 },
    { ...o, ...envelope, id: newId, startTime: time, actionDurationMs: (end - time) * 1000, audioInMs: (soundIn(o) + time - start) * 1000 },
  ];
}
