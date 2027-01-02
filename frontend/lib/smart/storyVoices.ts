// Script to storyboard: the voices of a new scene as sounds on its timeline, and Auto Lip Sync for who speaks them (lib/lipsync/speakers).
import type { EditorObject } from "@/types";
import { partOf, type Listened } from "@/lib/lipsync/auto";
import { lipSyncOf } from "@/lib/lipsync/known";
import type { LipSync } from "@/lib/lipsync/mouth";
import { patchesFor, voicesFor, type Spoken, type Stage } from "@/lib/lipsync/speakers";

type Said = { who: string; character: string; text: string };
/** A pose's mouths, looked up once however often the pose is used. */
export function lipsOnce() {
  const known = new Map<string, Promise<LipSync>>();
  return (pose: EditorObject) => { const key = pose.assetUrl || pose.id; if (!known.has(key)) known.set(key, lipSyncOf(pose)); return known.get(key)!; };
}

/**
 * `lines`: what is said, each with the frames of its recording; `said`: the same lines on the timeline (`object`: the pose that says it);
 * `poses`: the scene's characters. Gives all objects with the sounds and mouth shapes, and the poses that have no mouth to speak with.
 */
export async function voiceScene({ id, lines, said, files, recordings, poses, fps, lipOf }: {
  id: string;
  lines: Array<Said & { voice?: { file: number; from: number; to: number } }>;
  said: Array<Said & { object: string; from: number; to: number }>;
  files: Array<{ url: string; mimeType: string } | undefined>;
  recordings: Array<{ listened: Listened }>;
  poses: EditorObject[]; fps: number; lipOf: (pose: EditorObject) => Promise<LipSync>;
}): Promise<{ objects: EditorObject[]; mute: string[] }> {
  const rowOf = (pose: string) => { const layer = poses.find((one) => one.id === pose)?.layer; return poses.filter((one) => one.layer === layer); };
  const sounds = new Map<string, EditorObject>(), lanes: number[] = [], heard: Array<{ spoken: Spoken }> = [], mute = new Set<string>();
  for (const [i, { voice, text, who }] of lines.entries()) {
    const at = said[i], file = voice && files[voice.file], pose = at && poses.find((one) => one.id === at.object);
    if (!voice || !file || !pose) continue;
    const key = `${voice.file}:${voice.from}`, length = (voice.to - voice.from) / fps;
    let sound = sounds.get(key);
    if (!sound) {
      // One row for the voices; people who talk at the same time get a second one.
      let lane = lanes.findIndex((end) => end <= at.from + 0.001);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = at.from + length;
      sound = {
        id: `audio-${id}-${i}`, type: "audio", name: `${who}: ${text}`.slice(0, 60), x: 0, y: 0, scale: 1, assetKind: "audio", assetUrl: file.url, mimeType: file.mimeType, volume: 1,
        startTime: at.from, actionDurationMs: length * 1000, audioInMs: (voice.from / fps) * 1000, audioScript: text, audioSpeaker: pose.id,
        layer: `layer-${id}-voices-${lane}`, layerName: lane ? `Voices ${lane + 1}` : "Voices",
      };
      sounds.set(key, sound);
    }
    const stage: Stage = { characters: [pose], rowOf, lipOf };
    const spoken = await voicesFor({ sound, listened: partOf(recordings[voice.file].listened, voice.from, voice.to, fps), script: text, fps, stage, cast: {}, usual: pose.id });
    if (spoken.mute.length) mute.add(`${pose.layerName || pose.name} ${pose.actionName || ""}`.trim());
    heard.push({ spoken });
  }
  const first = [...new Map(poses.map((one) => [one.layer, one])).values()].map((one) => rowOf(one.id)[0]);
  const patches = heard.length ? await patchesFor(heard, { characters: first, rowOf, lipOf }, fps, true) : {};
  const voices = [...sounds.values()].sort((a, b) => String(a.layer).localeCompare(String(b.layer)) || Number(a.startTime) - Number(b.startTime));
  return { objects: [...poses.map((one) => (patches[one.id] ? { ...one, ...patches[one.id] } : one)), ...voices], mute: [...mute] };
}
