/**
 * Names remembered with the shape of what they were given to (lib/memory's NameRecord), across every character: a part being named is
 * offered the names of parts that look like it (Auto rig's name boxes), and Auto Name gives a part no other rule could name the name of a
 * part that looks almost the same.
 *
 * A look is the part drawn alone and fitted into 16 × 16 (one bit a pixel), its width over its height, where its centre is in the box of
 * what holds it, and its size there. A left part and a right part are mirror images: the shape and the place are also compared mirrored,
 * and the side in the name follows the side the part is on.
 */
import type { NameRecord } from "./memory";
import { oppositeName, sideOf } from "./rig";

export const SHAPE = 16;
export type PartLook = { bits: Uint8Array; ratio: number; at: [number, number]; size: number; kind: NameRecord["kind"] };

/** 16 × 16 alpha (> 60 = ink) from a 48 × 48 drawing: a pixel is ink when any of its 3 × 3 is (thin lines stay). */
export function bitsFrom(alpha: Uint8ClampedArray, side = SHAPE * 3): Uint8Array {
  const bits = new Uint8Array(SHAPE * SHAPE), k = side / SHAPE;
  for (let y = 0; y < SHAPE; y += 1) for (let x = 0; x < SHAPE; x += 1) {
    let ink = 0;
    for (let dy = 0; dy < k && !ink; dy += 1) for (let dx = 0; dx < k && !ink; dx += 1) if (alpha[((y * k + dy) * side + x * k + dx) * 4 + 3] > 60) ink = 1;
    bits[y * SHAPE + x] = ink;
  }
  return bits;
}
export function encodeBits(bits: Uint8Array): string {
  const bytes = new Uint8Array(bits.length / 8);
  bits.forEach((bit, i) => { if (bit) bytes[i >> 3] |= 1 << (i & 7); });
  return btoa(String.fromCharCode(...bytes));
}
export function decodeBits(text: string): Uint8Array {
  const bits = new Uint8Array(SHAPE * SHAPE);
  try {
    const raw = atob(text);
    for (let i = 0; i < bits.length; i += 1) bits[i] = (raw.charCodeAt(i >> 3) >> (i & 7)) & 1;
  } catch { /* a bad record: no ink */ }
  return bits;
}
const decoded = new Map<string, Uint8Array>();
const bitsOf = (text: string) => { let bits = decoded.get(text); if (!bits) { bits = decodeBits(text); decoded.set(text, bits); } return bits; };

function overlap(a: Uint8Array, b: Uint8Array, mirror: boolean): number {
  let both = 0, either = 0;
  for (let y = 0; y < SHAPE; y += 1) for (let x = 0; x < SHAPE; x += 1) {
    const p = a[y * SHAPE + x], q = b[y * SHAPE + (mirror ? SHAPE - 1 - x : x)];
    if (p && q) both += 1;
    if (p || q) either += 1;
  }
  return either ? both / either : 0;
}
const near = (a: number, b: number, far: number) => Math.max(0, 1 - Math.abs(Math.log(Math.max(1e-3, a) / Math.max(1e-3, b))) / Math.log(far));

/** How alike a part and a remembered one are (0 … 1), and whether as mirror images. */
export function likeness(look: PartLook, record: NameRecord): { score: number; mirrored: boolean } {
  const bits = bitsOf(record.shape);
  const ways = [false, true].map((mirrored) => {
    const shape = overlap(look.bits, bits, mirrored);
    const dx = look.at[0] - (mirrored ? -record.at[0] : record.at[0]), dy = look.at[1] - record.at[1];
    const place = Math.max(0, 1 - Math.hypot(dx, dy) / 0.6);
    // The shape first: without it nothing is alike; the place, the proportions and the size then tell like shapes apart.
    return { mirrored, score: shape * (0.55 + 0.45 * (0.5 * place + 0.3 * near(look.ratio, record.ratio, 3) + 0.2 * near(look.size || 0.01, record.size || 0.01, 4))) };
  });
  const best = ways[0].score >= ways[1].score ? ways[0] : ways[1];
  return { score: best.score * (look.kind === record.kind ? 1 : 0.8), mirrored: best.mirrored };
}

/** The remembered name, with the side of where this part is ("Left Hand" there, mirrored here: "Right Hand"). */
function nameHere(look: PartLook, record: NameRecord, mirrored: boolean): string {
  if (!sideOf(record.name)) return record.name;
  // On the middle line: the side the shapes say; else the side of its place against the remembered one's.
  const flipped = Math.abs(look.at[0]) < 0.04 || Math.abs(record.at[0]) < 0.04 ? mirrored : Math.sign(look.at[0]) !== Math.sign(record.at[0]);
  return flipped ? oppositeName(record.name) || record.name : record.name;
}

/** Names for a part, most alike first: those of this character a little before others; only names containing `typed` (when given). */
export function namesFor(look: PartLook, records: NameRecord[], options: { character?: string; typed?: string; taken?: (name: string) => boolean; max?: number; least?: number } = {}): string[] {
  const typed = options.typed?.trim().toLowerCase() || "";
  const best = new Map<string, number>();
  for (const record of records) {
    const { score, mirrored } = likeness(look, record);
    const value = score + (options.character && record.character === options.character ? 0.08 : 0);
    if (value < (options.least ?? 0.6)) continue;
    const name = nameHere(look, record, mirrored), key = name.toLowerCase();
    if (typed && !key.includes(typed)) continue;
    if ((best.get(key) ?? -1) < value) best.set(key, value);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [key, value] of [...best].sort((a, b) => b[1] - a[1])) {
    void value;
    const record = records.find((r) => r.name.toLowerCase() === key || (oppositeName(r.name) || "").toLowerCase() === key);
    const name = record ? (record.name.toLowerCase() === key ? record.name : oppositeName(record.name)!) : key;
    if (seen.has(key) || options.taken?.(name)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= (options.max ?? 5)) break;
  }
  return out;
}

/** Auto Name: the name of a remembered part that looks almost the same (or null). */
export function closeName(look: PartLook, records: NameRecord[], character?: string): string | null {
  let found: { name: string; score: number } | null = null;
  for (const record of records) {
    const { score, mirrored } = likeness(look, record);
    const value = score + (character && record.character === character ? 0.03 : 0);
    if (value >= 0.8 && (!found || value > found.score)) found = { name: nameHere(look, record, mirrored), score: value };
  }
  return found?.name ?? null;
}
