import { promises as fs } from "node:fs";
import path from "node:path";
import { localDataRoot, localMediaRoot } from "@/lib/server/localStore";
import { cleanBackground, cleanCharacter, emptySmart, MAX_SETUPS, type SmartMemory } from "@/lib/smart/setup";

/**
 * What CB Studio remembers for everyone, apart from any project or character (lib/memory has the types): the words added to the spelling
 * dictionary, and the names given to parts with each part's shape (Auto rig's name suggestions and Auto Name). Kept in memory.json next to
 * store.json. Mirrors backend/projects/memory.py.
 */
export type NameRecord = {
  key: string; name: string; shape: string; ratio: number; at: [number, number]; size: number; kind: "body" | "head" | "inner"; character: string; time: number;
};
/** A character's mouth drawings, kept for its next use: by mouth symbol, the frame for each sound. */
export type Mouths = Record<string, Record<string, Record<string, number>>>;
/** The lip sync sounds the user made, by character. */
export type OwnSound = { id: string; name: string; letters: string };
export type Memory = { words: string[]; names: NameRecord[]; mouths: Mouths; mouthSounds: Record<string, OwnSound[]>;
  /** The same by the drawings themselves (lib/lipsync/look drawingsKey): copies of a mouth, and the character uploaded again, have it too. */
  mouthSets: Mouths[string];
  /** Scene setup and Auto place: each background's and each character's setup (lib/smart/setup). */
  smart: SmartMemory };
export const MAX_MOUTHS = 500;
export const MAX_SETS = 3000;
/** A character's matched mouths, kept in its own folder so they go where it goes (a project file, another computer). */
export const LIPSYNC_FILE = "cb-lipsync.json";

export const MAX_WORDS = 5000;
export const MAX_NAMES = 4000;
const WORD = /^[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'’-]{0,39}$/;
const SHAPE = /^[A-Za-z0-9+/=]{1,400}$/;

const file = () => path.join(localDataRoot(), "memory.json");
let queue: Promise<unknown> = Promise.resolve();

const num = (value: unknown, lo: number, hi: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : null);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** A name record as it may be kept, or null. */
export function cleanRecord(value: unknown): NameRecord | null {
  if (!value || typeof value !== "object") return null;
  const one = value as Record<string, unknown>;
  const key = str(one.key, 300), name = str(one.name, 80), shape = str(one.shape, 400), character = str(one.character, 120);
  const ratio = num(one.ratio, 0.01, 100), size = num(one.size, 0, 1), time = num(one.time, 0, 1e14) ?? Date.now();
  const at = Array.isArray(one.at) ? one.at.map((v) => num(v, -2, 2)) : [];
  const kind = one.kind === "body" || one.kind === "head" || one.kind === "inner" ? one.kind : null;
  if (!key || !name || !SHAPE.test(shape) || ratio === null || size === null || at.length !== 2 || at.some((v) => v === null) || !kind) return null;
  return { key, name, shape, ratio, at: at as [number, number], size, kind, character, time };
}

/** { name: { sound: frame } } as it may be kept, or null. */
function cleanCharts(value: unknown): Mouths[string] | null {
  if (!value || typeof value !== "object") return null;
  const charts: Mouths[string] = {};
  for (const [item, chart] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
    if (!chart || typeof chart !== "object") return null;
    charts[item.slice(0, 300)] = Object.fromEntries(Object.entries(chart as Record<string, unknown>).slice(0, 60)
      .flatMap(([sound, frame]) => (typeof frame === "number" && Number.isInteger(frame) && frame >= 0 && frame < 10000 ? [[sound.slice(0, 10), frame]] : [])));
  }
  return charts;
}

/** { key: the character's file, charts: { symbol: { sound: frame } }, sets: the same by the drawings } as it may be kept, or null. */
function cleanMouth(value: unknown): { key: string; charts: Mouths[string]; own: OwnSound[]; sets: Mouths[string] } | null {
  if (!value || typeof value !== "object") return null;
  const one = value as Record<string, unknown>;
  const key = str(one.key, 600), charts = cleanCharts(one.charts), sets = one.sets === undefined ? {} : cleanCharts(one.sets);
  if (!key || !charts || !sets) return null;
  const own = (Array.isArray(one.own) ? one.own : []).slice(0, 40).flatMap((sound: Record<string, unknown> | null) => {
    const id = str(sound?.id, 10), name = str(sound?.name, 12);
    return id && name ? [{ id, name, letters: str(sound?.letters, 60) }] : [];
  });
  return { key, charts, own, sets };
}

/** Puts the matched mouths into the character's own folder too. */
async function keepWithCharacter(mouth: NonNullable<ReturnType<typeof cleanMouth>>) {
  const [, id, inside] = mouth.key.match(/^\/media\/character_libraries\/([a-f0-9]{32})\/(.+)$/) || [];
  if (!id) return;
  const root = path.join(localMediaRoot(), "character_libraries", id);
  if (!(await fs.stat(root).then((s) => s.isDirectory(), () => false))) return;
  const target = path.join(root, LIPSYNC_FILE);
  const had = await fs.readFile(target, "utf8").then((text) => JSON.parse(text) as { sets?: Mouths[string]; own?: Record<string, OwnSound[]> }).catch(() => null);
  const own = { ...had?.own, [inside]: mouth.own };
  if (!mouth.own.length) delete own[inside];
  const temp = path.join(root, `.${LIPSYNC_FILE}.${process.pid}.${Date.now()}`);
  await fs.writeFile(temp, JSON.stringify({ version: 1, sets: { ...had?.sets, ...mouth.sets }, own }), "utf8");
  await fs.rename(temp, target);
}

async function read(): Promise<Memory> {
  try {
    const parsed = JSON.parse(await fs.readFile(file(), "utf8")) as Partial<Memory>;
    return {
      words: Array.isArray(parsed.words) ? parsed.words.filter((w): w is string => typeof w === "string" && WORD.test(w)) : [],
      names: Array.isArray(parsed.names) ? parsed.names.map(cleanRecord).filter((r): r is NameRecord => Boolean(r)) : [],
      mouths: parsed.mouths && typeof parsed.mouths === "object" ? parsed.mouths : {},
      mouthSounds: parsed.mouthSounds && typeof parsed.mouthSounds === "object" ? parsed.mouthSounds : {},
      mouthSets: parsed.mouthSets && typeof parsed.mouthSets === "object" ? parsed.mouthSets : {},
      smart: readSmart(parsed.smart),
    };
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return { words: [], names: [], mouths: {}, mouthSounds: {}, mouthSets: {}, smart: emptySmart() };
    throw error;
  }
}

export async function readMemory(): Promise<Memory> {
  await queue.catch(() => undefined);
  return read();
}

/** Saved setups as they are read: whatever does not hold up is left out. */
function readSmart(value: unknown): SmartMemory {
  const kept = emptySmart(), one = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof SmartMemory, unknown>>;
  for (const [key, raw] of Object.entries(one.backgrounds || {})) { const setup = cleanBackground(raw); if (setup) kept.backgrounds[key] = setup; }
  for (const [key, raw] of Object.entries(one.characters || {})) { const setup = cleanCharacter(raw); if (setup) kept.characters[key] = setup; }
  return kept;
}

/** { background: { key, setup } } and / or { character: { key, setup } } as it may be kept, or null. */
function cleanSmart(value: unknown): { background?: [string, NonNullable<ReturnType<typeof cleanBackground>>]; character?: [string, NonNullable<ReturnType<typeof cleanCharacter>>] } | null {
  if (!value || typeof value !== "object") return null;
  const one = value as { background?: { key?: unknown; setup?: unknown }; character?: { key?: unknown; setup?: unknown } };
  const made: NonNullable<ReturnType<typeof cleanSmart>> = {};
  if (one.background !== undefined) {
    const key = str(one.background?.key, 600), setup = cleanBackground(one.background?.setup);
    if (!key || !setup) return null;
    made.background = [key, setup];
  }
  if (one.character !== undefined) {
    const key = str(one.character?.key, 200), setup = cleanCharacter(one.character?.setup);
    if (!key || !setup) return null;
    made.character = [key, setup];
  }
  return made.background || made.character ? made : null;
}
const withSetup = <T>(all: Record<string, T>, [key, setup]: [string, T]): Record<string, T> =>
  Object.fromEntries([...Object.entries(all).filter(([other]) => other !== key), [key, setup] as const].slice(-MAX_SETUPS));

/** Adds words and / or name records (a record replaces the one with its key; the oldest go past the limits). */
export async function addToMemory(data: { word?: unknown; names?: unknown; mouth?: unknown; smart?: unknown }): Promise<Memory | { error: string }> {
  const word = data.word === undefined ? null : str(data.word, 40);
  if (word !== null && !WORD.test(word)) return { error: "Not a word" };
  const records = data.names === undefined ? [] : Array.isArray(data.names) ? data.names.slice(0, 500).map(cleanRecord) : [null];
  if (records.some((r) => !r)) return { error: "Bad name record" };
  const mouth = data.mouth === undefined ? undefined : cleanMouth(data.mouth);
  if (mouth === null) return { error: "Bad mouth chart" };
  const smart = data.smart === undefined ? undefined : cleanSmart(data.smart);
  if (smart === null) return { error: "Bad scene setup" };
  if (word === null && !records.length && !mouth && !smart) return { error: "Nothing to remember" };
  const run = queue.then(async () => {
    const memory = await read();
    if (word && !memory.words.some((w) => w.toLowerCase() === word.toLowerCase())) memory.words = [...memory.words, word].slice(-MAX_WORDS);
    if (records.length) {
      const fresh = new Map(records.map((r) => [r!.key, r!]));
      memory.names = [...memory.names.filter((r) => !fresh.has(r.key)), ...fresh.values()].slice(-MAX_NAMES);
    }
    if (mouth) {
      const rest = Object.entries(memory.mouths).filter(([key]) => key !== mouth.key);
      memory.mouths = Object.fromEntries([...rest, [mouth.key, mouth.charts] as const].slice(-MAX_MOUTHS));
      const sounds = Object.entries(memory.mouthSounds).filter(([key]) => key !== mouth.key);
      memory.mouthSounds = Object.fromEntries([...sounds, ...(mouth.own.length ? [[mouth.key, mouth.own] as const] : [])].slice(-MAX_MOUTHS));
      const sets = Object.entries(memory.mouthSets).filter(([key]) => !mouth.sets[key]);
      memory.mouthSets = Object.fromEntries([...sets, ...Object.entries(mouth.sets)].slice(-MAX_SETS));
    }
    if (smart?.background) memory.smart.backgrounds = withSetup(memory.smart.backgrounds, smart.background);
    if (smart?.character) memory.smart.characters = withSetup(memory.smart.characters, smart.character);
    await fs.mkdir(localDataRoot(), { recursive: true });
    const temp = `${file()}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, JSON.stringify(memory), "utf8");
    await fs.rename(temp, file());
    // (Remembered all the same when the character's folder cannot be written.)
    if (mouth) await keepWithCharacter(mouth).catch(() => undefined);
    return memory;
  });
  queue = run.catch(() => undefined);
  return run;
}
