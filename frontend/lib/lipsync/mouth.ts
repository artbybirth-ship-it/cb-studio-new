// Lip sync: the mouth sounds (Animate's 12, B and Th, and the user's own), which frame of a character's mouth symbol shows each, and the
// mouth track (which sound from when). No imports: the scene engine (and so the export bundle) uses it.

export const VISEMES = ["Neutral", "Ah", "B", "D", "Ee", "F", "L", "M", "Oh", "R", "S", "Th", "Uh", "W-Oo"] as const;
export type BuiltIn = (typeof VISEMES)[number];
/** A sound: a built-in one by its name, one of the user's own by its id. */
export type Viseme = string;
/** A sound the user made. `letters`: what is spoken with it ("च, छ, ch"), for Auto Lip Sync; empty: only placed by hand. */
export type OwnSound = { id: string; name: string; letters: string };

/** Which sounds each mouth is for, shown while setting up. */
export const VISEME_HINTS: Record<BuiltIn, string> = {
  Neutral: "closed, resting (silence)", Ah: "आ · a in “father”", B: "ब भ प · b p", D: "ट ड त न क ग · t d n k g", Ee: "इ ई ए · ee, e", F: "फ व · f v",
  L: "ल · l", M: "म · m (lips closed)", Oh: "ओ औ · o", R: "र · r", S: "स श च ज · s sh ch j", Th: "थ द ध · th in “think”, “this”",
  Uh: "अ · u in “cup”", "W-Oo": "उ ऊ · w, oo",
};

/** A sound with no drawing of its own borrows from the nearest one that has. */
const LIKE: Record<BuiltIn, BuiltIn[]> = {
  Neutral: ["M", "B"], M: ["B", "Neutral"], B: ["M", "Neutral"], Ah: ["Uh", "Oh", "Ee"], D: ["Th", "S", "Ee", "Uh"], Th: ["D", "L", "S", "Ee"],
  Ee: ["S", "D", "Uh", "Ah"], F: ["D", "S", "Ee", "M"], L: ["Th", "D", "Ah", "Ee"], Oh: ["W-Oo", "Ah"], R: ["Uh", "Oh", "D"], S: ["D", "Ee"],
  Uh: ["Ah", "Ee"], "W-Oo": ["Oh", "R"],
};

/** The built-in sound a letter is spoken with (two-letter ones first). */
const LETTERS: Array<[BuiltIn, string]> = [
  ["S", "sh ch स श ष च छ ज झ s j z c x"], ["Th", "th थ द ध"], ["F", "ph फ व f v"], ["W-Oo", "oo उ ऊ ु ू w u q"], ["Ee", "ee इ ई ए ऐ ि ी े ै य e i y"],
  ["B", "ब भ प b p"], ["M", "म m"], ["L", "ल l"], ["R", "र ऋ ड़ ढ़ r"], ["Oh", "ओ औ ो ौ o"], ["Ah", "आ ा a"], ["Uh", "अ ह h"],
  ["D", "ट ठ ड ढ त न ण क ख ग घ t d n k g"],
];
/** The built-in sound nearest to one of the user's own, by its first letters; null when it has none that are known. */
export function nearestTo(letters: string): BuiltIn | null {
  const first = letters.normalize("NFC").toLowerCase().split(/[\s,;/·]+/).find(Boolean) || "";
  for (const length of [2, 1]) {
    const part = first.slice(0, length);
    if (part.length === length) for (const [sound, list] of LETTERS) if (list.normalize("NFC").split(" ").includes(part)) return sound;
  }
  return null;
}

export type MouthChart = Record<string, number>;
/** A placed character's lip sync. `charts`: by mouth symbol (a pose may use another copy of the mouth), the frame for each sound.
 *  `keys`: [scene milliseconds, sound, how loud it is spoken (-100 … 100, by Auto Lip Sync)], in time order; each holds until the next.
 *  `own`: the user's own sounds. `pitch`: [scene milliseconds, -100 … 100], the voice's rise and fall, straight lines between.
 *  `feel`: how much (0 … 100) loudness opens the mouth, and the pitch moves the head and the eyebrows. */
export type MouthKey = [number, Viseme, number?];
export type Feel = { mouth: number; head: number; brows: number };
/** A talking mouth lent by another pose of the same character (lib/native/lend.ts), for a pose whose own lips have too few drawings: shown in
 *  place of a piece of the head (LipSync `lent`, by that piece's symbol). `item`: what is drawn there, it holds the mouth symbol `mouth`;
 *  "" when the piece is only left out (lips on top of the one replaced); `m`: where, in that piece's space. */
export type LentMouth = { item: string; mouth: string; m: [number, number, number, number, number, number] };
/** A lent mouth's drawing for silence: none, the pose's own lips show. */
export const OWN_LIPS = -1;
export type LipSync = { lent?: Record<string, LentMouth>; charts: Record<string, MouthChart>; keys: MouthKey[]; own?: OwnSound[]; pitch?: Array<[number, number]>; feel?: Partial<Feel> };
export const FEEL: Feel = { mouth: 50, head: 50, brows: 50 };

export const isBuiltIn = (sound: Viseme): sound is BuiltIn => (VISEMES as readonly string[]).includes(sound);
export const soundName = (sound: Viseme, own?: OwnSound[]) => own?.find((one) => one.id === sound)?.name || (isBuiltIn(sound) ? sound : "?");

export function frameFor(chart: MouthChart, sound: Viseme, own?: OwnSound[]): number | null {
  const base = isBuiltIn(sound) ? sound : nearestTo(own?.find((one) => one.id === sound)?.letters || "");
  for (const one of [sound, ...(base ? [base, ...LIKE[base]] : []), "Neutral"]) if (chart[one] != null) return chart[one];
  return null;
}

const SHUT = ["Neutral", "M", "B", "F"];
/** A sound spoken with an open mouth (a loud one opens wider). */
export const opens = (sound: Viseme, own?: OwnSound[]) => !SHUT.includes(isBuiltIn(sound) ? sound : nearestTo(own?.find((one) => one.id === sound)?.letters || "") || "Neutral");

/** One of the user's own sounds taken away: its drawings go, and where it was placed the sound it is nearest to takes over. */
export function withoutSound(lip: LipSync, id: string): Pick<LipSync, "charts" | "keys" | "own"> {
  const instead = nearestTo(lip.own?.find((one) => one.id === id)?.letters || "") || "Neutral";
  return {
    charts: Object.fromEntries(Object.entries(lip.charts).map(([item, chart]) => [item, Object.fromEntries(Object.entries(chart).filter(([sound]) => sound !== id))])),
    keys: lip.keys.map(([ms, sound, ...size]): MouthKey => [ms, sound === id ? instead : sound, ...size]),
    own: lip.own?.filter((one) => one.id !== id),
  };
}

/** The key that holds at `seconds`. */
function heldAt(keys: LipSync["keys"], seconds: number): MouthKey | null {
  const ms = seconds * 1000 + 0.5;
  let found: MouthKey | null = null;
  for (const key of keys) { if (key[0] > ms) break; found = key; }
  return found;
}
/** The sound at `seconds` (Neutral before the first key). */
export const visemeAt = (keys: LipSync["keys"], seconds: number): Viseme => heldAt(keys, seconds)?.[1] ?? "Neutral";

/** What the voice does to the drawing now: `open` the mouth's extra height (0.2: a fifth taller), `head` and `brows` -1 … 1 (up). */
export type Talk = { open: number; head: number; brows: number };
/** The voice at `seconds`; null: nothing to move. */
export function talkAt(lip: LipSync | undefined, seconds: number): Talk | null {
  if (!lip?.keys?.length) return null;
  const feel = { ...FEEL, ...lip.feel }, key = heldAt(lip.keys, seconds), ms = seconds * 1000, line = lip.pitch || [];
  const size = key?.[2] && opens(key[1], lip.own) ? key[2] / 100 : 0;
  let level = 0;
  const after = line.findIndex(([at]) => at > ms);
  if (after > 0) { const [a, p] = line[after - 1], [b, q] = line[after]; level = (p + ((q - p) * (ms - a)) / (b - a)) / 100; }
  // In steps too small to see, so a still moment is the same drawing.
  const step = (value: number) => Math.round(value * 50) / 50 || 0;
  const talk = { open: step(size * 0.5 * (feel.mouth / 100)), head: step(level * (feel.head / 100)), brows: step(level * (feel.brows / 100)) };
  return talk.open || talk.head || talk.brows ? talk : null;
}

/** The frame each mouth symbol shows at `seconds`; null: no lip sync, the pose plays its mouth as it is. */
export function mouthFrames(lip: LipSync | undefined, seconds: number): Record<string, number> | null {
  if (!lip?.keys?.length) return null;
  const viseme = visemeAt(lip.keys, seconds);
  const out: Record<string, number> = {};
  for (const [item, chart] of Object.entries(lip.charts || {})) {
    const frame = frameFor(chart, viseme, lip.own);
    if (frame != null) out[item] = frame;
  }
  return out;
}

const near = (a: number, b: number) => Math.abs(a - b) <= 2;
const sorted = (keys: LipSync["keys"]) => [...keys].sort((a, b) => a[0] - b[0]);
/** A key at `ms` (the one there is replaced). */
export const setKey = (keys: LipSync["keys"], ms: number, viseme: Viseme) => sorted([...keys.filter(([at]) => !near(at, ms)), [Math.round(ms), viseme]]);
export const removeKey = (keys: LipSync["keys"], ms: number) => keys.filter(([at]) => !near(at, ms));
/** A key dragged to another time (a key already there gives way). */
export function moveKey(keys: LipSync["keys"], from: number, to: number) {
  const moved = keys.find(([at]) => near(at, from));
  if (!moved) return keys;
  const [, sound, ...size] = moved, ms = Math.round(Math.max(0, to));
  return sorted([...removeKey(keys, from).filter(([at]) => !near(at, ms)), [ms, sound, ...size]]);
}
export const keyAt = (keys: LipSync["keys"], ms: number) => keys.find(([at]) => near(at, ms)) || null;
