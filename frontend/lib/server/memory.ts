import { promises as fs } from "node:fs";
import path from "node:path";
import { localDataRoot } from "@/lib/server/localStore";

/**
 * What CB Studio remembers for everyone, apart from any project or character (lib/memory has the types): the words added to the spelling
 * dictionary, and the names given to parts with each part's shape (Auto rig's name suggestions and Auto Name). Kept in memory.json next to
 * store.json. Mirrors backend/projects/memory.py.
 */
export type NameRecord = {
  key: string; name: string; shape: string; ratio: number; at: [number, number]; size: number; kind: "body" | "head" | "inner"; character: string; time: number;
};
export type Memory = { words: string[]; names: NameRecord[] };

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

async function read(): Promise<Memory> {
  try {
    const parsed = JSON.parse(await fs.readFile(file(), "utf8")) as Partial<Memory>;
    return {
      words: Array.isArray(parsed.words) ? parsed.words.filter((w): w is string => typeof w === "string" && WORD.test(w)) : [],
      names: Array.isArray(parsed.names) ? parsed.names.map(cleanRecord).filter((r): r is NameRecord => Boolean(r)) : [],
    };
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return { words: [], names: [] };
    throw error;
  }
}

export async function readMemory(): Promise<Memory> {
  await queue.catch(() => undefined);
  return read();
}

/** Adds words and / or name records (a record replaces the one with its key; the oldest go past the limits). */
export async function addToMemory(data: { word?: unknown; names?: unknown }): Promise<Memory | { error: string }> {
  const word = data.word === undefined ? null : str(data.word, 40);
  if (word !== null && !WORD.test(word)) return { error: "Not a word" };
  const records = data.names === undefined ? [] : Array.isArray(data.names) ? data.names.slice(0, 500).map(cleanRecord) : [null];
  if (records.some((r) => !r)) return { error: "Bad name record" };
  if (word === null && !records.length) return { error: "Nothing to remember" };
  const run = queue.then(async () => {
    const memory = await read();
    if (word && !memory.words.some((w) => w.toLowerCase() === word.toLowerCase())) memory.words = [...memory.words, word].slice(-MAX_WORDS);
    if (records.length) {
      const fresh = new Map(records.map((r) => [r!.key, r!]));
      memory.names = [...memory.names.filter((r) => !fresh.has(r.key)), ...fresh.values()].slice(-MAX_NAMES);
    }
    await fs.mkdir(localDataRoot(), { recursive: true });
    const temp = `${file()}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temp, JSON.stringify(memory), "utf8");
    await fs.rename(temp, file());
    return memory;
  });
  queue = run.catch(() => undefined);
  return run;
}
