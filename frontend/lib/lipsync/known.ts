// The mouth drawings matched for a placed character: what the user matched (saved with the character, for every copy of the mouth), and
// for the rest what the app finds by itself (the .fla's frame labels, or how the drawings look).
import { loadMemory } from "@/lib/memory";
import { createNativeCharacter, type MouthSymbol, type NativeCharacter } from "@/lib/native/character";
import { resolvePoseSource } from "@/lib/native/resolve";
import type { EditorObject } from "@/types";
import { OWN_LIPS, withMoods, type LipSync, type Mood, type MoodFace, type MouthChart, type OwnSound } from "./mouth";

type Charts = Record<string, MouthChart>;
/** What was matched by hand. `key`: the character's file; `charts` by mouth symbol; `sets` by the drawings (look.ts drawingsKey). */
export type Saved = { key: string; charts: Charts; sets: Charts; own: OwnSound[] };

/** The matching a character brings along in its own folder (lib/server/memory LIPSYNC_FILE). */
async function broughtAlong(key: string): Promise<{ sets: Charts; own: OwnSound[] }> {
  const [, folder, inside] = key.match(/^(\/media\/character_libraries\/[a-f0-9]{32}\/)(.+)$/) || [];
  const file = folder ? await fetch(`${folder}cb-lipsync.json`, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).catch(() => null) : null;
  return { sets: file?.sets || {}, own: file?.own?.[inside] || [] };
}
export async function savedMouths(flaUrl: string): Promise<Saved> {
  const key = flaUrl.split("?")[0];
  const [memory, file] = await Promise.all([loadMemory(), broughtAlong(key)]);
  return { key, charts: memory.mouths?.[key] || {}, sets: { ...file.sets, ...memory.mouthSets }, own: memory.mouthSounds?.[key] || file.own };
}

/** The matching to use for each mouth symbol: what was matched by hand wins, sound by sound, over what the app found by itself. */
export function mouthCharts(symbols: MouthSymbol[], placed: Charts, saved: Saved, keyOf: (item: string) => string): Charts {
  // Matched before copies were known by their drawings: the same drawings under another name have it too.
  const sets: Charts = {};
  for (const [item, chart] of Object.entries(saved.charts)) { const key = keyOf(item); if (key && Object.keys(chart).length) sets[key] = { ...sets[key], ...chart }; }
  Object.assign(sets, saved.sets);
  const all: Charts = {};
  for (const item of new Set([...Object.keys(saved.charts), ...Object.keys(placed)])) all[item] = { ...placed[item], ...saved.charts[item], ...sets[keyOf(item)] };
  for (const { item, key, auto, by, lent } of symbols) {
    // (Labels are newer than a matching kept under the symbol's name alone: that was for the file before it had them.)
    const chart = by === "labels" ? { ...placed[item], ...auto, ...sets[key] } : { ...auto, ...placed[item], ...saved.charts[item], ...sets[key] };
    // (Silent: the pose's own lips.)
    if (lent) chart.Neutral = OWN_LIPS;
    if (Object.keys(chart).length) all[item] = chart;
  }
  return all;
}

/** Where the mouths lent by other poses are shown (LipSync `lent`); undefined: this pose has its own. */
export const lentOf = (symbols: MouthSymbol[]): LipSync["lent"] => (symbols.some((one) => one.lent) ? Object.assign({}, ...symbols.map((one) => one.lent)) : undefined);

/** `made`: the character already loaded. */
export async function lipSyncOf(character: EditorObject, made?: NativeCharacter): Promise<LipSync> {
  const lip = character.lipSync || { charts: {}, keys: [] };
  const source = character.assetUrl ? await resolvePoseSource(character.assetUrl).catch(() => null) : null;
  if (!source) return lip;
  const drawn = made || createNativeCharacter(character);
  const [saved, ok] = await Promise.all([savedMouths(source.flaUrl), made ? true : drawn.load().catch(() => false)]);
  const symbols = ok ? drawn.mouthSymbols() : [];
  const charts = mouthCharts(symbols, lip.charts, saved, ok ? drawn.mouthKey : () => "");
  return { ...lip, charts, lent: ok ? lentOf(symbols) : lip.lent, own: [...saved.own, ...(lip.own || []).filter((one) => !saved.own.some((had) => had.id === one.id))] };
}
/** Some mouth drawings are matched to sounds. */
export const hasMouths = (lip: LipSync) => Object.values(lip.charts).some((chart) => Object.keys(chart).length > 0);
/** A pose that shows no mouth that could talk (from the side, from behind), and there is none to lend it. */
export const NO_MOUTH = "This pose has no talking mouth.";

/** The moods a loaded character has faces for, their mouths as matched by hand where they were (on the face itself, in Mouth Shapes). */
export function moodsOf(drawn: NativeCharacter, saved: Saved): Partial<Record<Mood, MoodFace>> {
  const sets = { ...saved.sets };
  for (const [item, chart] of Object.entries(saved.charts)) { const key = drawn.mouthKey(item); if (key && !saved.sets[key]) sets[key] = chart; }
  return Object.fromEntries(Object.entries(drawn.moodFaces()).map(([mood, face]) => [mood, { ...face, charts: Object.fromEntries(Object.entries(face.charts).map(([item, chart]) => [item, { ...chart, ...sets[drawn.mouthKey(item)] }])) }]));
}
/** The same for a placed pose, with its lip sync. */
export async function moodsFor(pose: EditorObject): Promise<{ lip: LipSync; faces: Partial<Record<Mood, MoodFace>> } | null> {
  const drawn = createNativeCharacter(pose), source = pose.assetUrl ? await resolvePoseSource(pose.assetUrl).catch(() => null) : null;
  if (!source || !(await drawn.load().catch(() => false))) return null;
  return { lip: await lipSyncOf(pose, drawn), faces: moodsOf(drawn, await savedMouths(source.flaUrl)) };
}
/** A placed character's lip sync on another pose than it was made for (Swap): that pose's mouths, and its faces for the moods. Null: nothing to change. */
export async function lipSyncOn(pose: EditorObject): Promise<LipSync | null> {
  const made = pose.lipSync ? await moodsFor(pose) : null;
  return made && withMoods(made.lip, pose.lipSync!.moods?.keys || [], made.faces);
}
