// Who speaks what: a script with names ("Titu: …") to each character's own mouth track, and quiet lips for who listens.
import type { EditorObject } from "@/types";
import { conversationIn, shapesFor, type AutoResult, type Listened } from "./auto";
import { hasMouths, lipSyncOf } from "./known";
import type { LipSync } from "./mouth";
import { nameFit, scriptLines, withSpeakers, type ScriptLine } from "./speech";
import { putVoice } from "./voice";

/** Which character a name in the script is (by the name in small letters; "": nobody here). What the user chose; the rest is found by name. */
export type Cast = Record<string, string>;
export type Stage = {
  /** The characters that can speak, one for each timeline row, and the placed poses on a character's row. */
  characters: EditorObject[];
  rowOf: (id: string) => EditorObject[];
  /** A pose's lip sync with its mouths matched. */
  lipOf?: (pose: EditorObject) => Promise<LipSync>;
};
/** The character (of `characters`) whose row a placed pose is on. */
export const onRowOf = ({ characters, rowOf }: Stage, id: string | undefined) => {
  const row = id ? rowOf(id) : [];
  return characters.find((one) => row.some((member) => member.id === one.id))?.id || "";
};
export const castKey = (name: string) => name.trim().toLowerCase();
/** The names a script uses, each once. */
export const namesIn = (lines: ScriptLine[]) => lines.map((line) => line.who).filter((who, i, all) => who && all.findIndex((one) => castKey(one) === castKey(who)) === i);
export function whoIs(name: string, names: string[], stage: Stage, cast: Cast, usual: string): string {
  const chosen = cast[castKey(name)];
  if (chosen !== undefined) return chosen;
  const found = stage.characters.map((one) => ({ id: one.id, fit: nameFit(one.name, name) })).filter((one) => one.fit).sort((a, b) => b.fit - a.fit)[0];
  return found?.id || (names.length === 1 ? usual : "");
}

export type Spoken = {
  voices: Array<{ speaker: string; voice: AutoResult }>;
  /** Characters with lines but no mouth to say them. */
  mute: string[];
  /** Names that are no character here. */
  nobody: string[];
  /** The script has several speakers. */
  shared: boolean;
  byScript: boolean;
};
/** The mouth shapes a sound gives to each character that speaks in it. `usual`: who speaks where the script names nobody. */
export async function voicesFor({ sound, listened, script, fps, stage, cast, usual }: { sound: EditorObject; listened: Listened; script: string; fps: number; stage: Stage; cast: Cast; usual: string }): Promise<Spoken> {
  const lines = withSpeakers(scriptLines(script)), names = namesIn(lines);
  const ids = lines.map((line) => (line.who ? whoIs(line.who, names, stage, cast, usual) : usual)), speakers = [...new Set(ids)];
  const lipOf = stage.lipOf || ((pose: EditorObject) => lipSyncOf(pose));
  const out: Spoken = { voices: [], mute: [], nobody: names.filter((name) => !whoIs(name, names, stage, cast, usual)), shared: speakers.length > 1, byScript: true };
  const told = out.shared ? await conversationIn({ sound, listened, lines, fps }) : null;
  if (out.shared && !told) throw new Error("The script does not match this sound, so I can't tell who speaks when. Paste only what is said in this sound.");
  for (const id of out.shared ? speakers.filter(Boolean) : [speakers[0] ?? usual]) {
    const character = stage.characters.find((one) => one.id === id), lip = character && await lipOf(stage.rowOf(id).find((one) => one.id === id) || character);
    if (!character || !lip || !hasMouths(lip)) { out.mute.push(character?.name || ""); continue; }
    // (Names are not spoken; a script of no names is taken as it is written.)
    const voice = told ? told(ids.map((one) => one === id), lip.own || []) : await shapesFor({ sound, listened, script: names.length ? lines.map((line) => line.text).join("\n") : script, fps, own: lip.own || [] });
    if (!voice.byScript) out.byScript = false;
    out.voices.push({ speaker: id, voice });
  }
  return out;
}

/**
 * What changes on the placed poses: every voice on its speaker's whole row, in the order given. `was`: who spoke a sound before; a
 * character who no longer does falls silent there. `hush`: the characters who only listen keep their lips closed (a pose can have mouth
 * movements of its own); one who has mouth shapes already is quiet where it has none, and stays as it is.
 */
export async function patchesFor(said: Array<{ spoken: Spoken; was?: string }>, stage: Stage, fps: number, hush: boolean): Promise<Record<string, Partial<EditorObject>>> {
  const lips = new Map<string, LipSync>(), lipOf = stage.lipOf || ((pose: EditorObject) => lipSyncOf(pose));
  const put = async (id: string, voice: Parameters<typeof putVoice>[1]) => { for (const pose of stage.rowOf(id)) lips.set(pose.id, putVoice(lips.get(pose.id) || await lipOf(pose), voice, fps)); };
  for (const { spoken, was } of said) {
    const first = spoken.voices[0]?.voice;
    if (first && was && !spoken.voices.some((one) => one.speaker === was) && stage.rowOf(was).some((pose) => pose.lipSync?.keys.length))
      await put(was, { start: first.start, frames: first.frames.map(() => "Neutral"), sizes: [], pitch: [] });
  }
  for (const { spoken } of said) for (const { speaker, voice } of spoken.voices) await put(speaker, voice);
  if (hush) for (const { id } of stage.characters) for (const pose of stage.rowOf(id)) {
    if (lips.has(pose.id) || pose.lipSync?.keys.length) continue;
    const from = Math.max(0, Number(pose.startTime || 0)), to = pose.actionDurationMs ? from + pose.actionDurationMs / 1000 : Infinity;
    const heard = said.flatMap(({ spoken }) => spoken.voices.map(({ voice }) => voice)).filter((voice) => voice.start / fps < to && (voice.start + voice.frames.length) / fps > from);
    if (!heard.length) continue;
    const lip = await lipOf(pose);
    if (hasMouths(lip)) lips.set(pose.id, { ...lip, keys: [[Math.round((Math.min(...heard.map((voice) => voice.start)) / fps) * 1000), "Neutral"]] });
  }
  return Object.fromEntries([...lips].map(([id, lipSync]) => [id, { lipSync }]));
}
