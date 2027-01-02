import type { OwnSound } from "./lipsync/mouth";
import { emptySmart, type BackgroundSetup, type CharacterSetup, type SmartMemory } from "./smart/setup";

/**
 * What CB Studio remembers for everyone (/api/assets/memory: lib/server/memory.ts and backend/projects/memory.py): the words added to the
 * spelling dictionary (lib/spell) and the names given to parts with each part's shape (lib/nameMemory).
 */
export type NameRecord = {
  /** Which part: character, symbol and place ("c1|Symbol 4|Layer_1|0|0"); a new name for it replaces the old one. */
  key: string;
  /** As it was typed, without the character's code. */
  name: string;
  /** The part drawn alone, 16 × 16, one bit a pixel (base64). */
  shape: string;
  /** Width over height. */
  ratio: number;
  /** Its centre in the box of what holds it (−0.5 … 0.5; x as seen, the character's right on the left). */
  at: [number, number];
  /** Its size: its box's longer side over that of what holds it. */
  size: number;
  /** A part of the pose, of the head, or inside another part. */
  kind: "body" | "head" | "inner";
  character: string;
  time: number;
};
export type Memory = { words: string[]; names: NameRecord[]; mouths?: Record<string, Record<string, Record<string, number>>>;
  /** The lip sync sounds the user made, by character. */
  mouthSounds?: Record<string, OwnSound[]>;
  /** The matched mouths by their drawings (lib/lipsync/look drawingsKey), whatever character or pose has them. */
  mouthSets?: Record<string, Record<string, number>>;
  /** Scene setup and Auto place (lib/smart/setup). */
  smart?: SmartMemory };

let memory: Promise<Memory> | null = null;
const listeners = new Set<(memory: Memory) => void>();

export function loadMemory(): Promise<Memory> {
  if (!memory) memory = fetch("/api/assets/memory", { cache: "no-store" }).then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((data: Memory) => ({ words: Array.isArray(data?.words) ? data.words : [], names: Array.isArray(data?.names) ? data.names : [], mouths: data?.mouths || {}, mouthSounds: data?.mouthSounds || {}, mouthSets: data?.mouthSets || {}, smart: data?.smart || emptySmart() }))
    .catch(() => { memory = null; return { words: [], names: [], mouths: {} }; });
  return memory;
}
export function onMemory(listener: (memory: Memory) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

async function send(body: { word?: string; names?: NameRecord[]; mouth?: { key: string; charts: Record<string, Record<string, number>>; own: OwnSound[]; sets: Record<string, Record<string, number>> };
  smart?: { background?: { key: string; setup: BackgroundSetup }; character?: { key: string; setup: CharacterSetup } } }): Promise<boolean> {
  try {
    const res = await fetch("/api/assets/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return false;
    const data = (await res.json()) as Memory;
    memory = Promise.resolve(data);
    listeners.forEach((listener) => listener(data));
    return true;
  } catch { return false; }
}
/** Adds a word to the spelling dictionary, for everyone. */
export const addWord = (word: string) => send({ word });
/** Remembers names given to parts (a part's new name replaces its old one). */
export const rememberNames = (names: NameRecord[]) => (names.length ? send({ names }) : Promise.resolve(true));
/** Remembers a character's mouth drawings (by symbol; `sets`: by the drawings, for every copy) and the user's own sounds (lip sync). */
export const rememberMouth = (key: string, charts: Record<string, Record<string, number>>, own: OwnSound[], sets: Record<string, Record<string, number>>) => send({ mouth: { key, charts, own, sets } });
/** Keeps a background's scene setup (by the picture's address), for every project. */
export const rememberBackground = (key: string, setup: BackgroundSetup) => send({ smart: { background: { key, setup } } });
/** Keeps a character's height and pose details, for every project. */
export const rememberCharacter = (key: string, setup: CharacterSetup) => send({ smart: { character: { key, setup } } });
