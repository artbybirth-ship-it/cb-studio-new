// Auto Lip Sync's rules: a script (Hindi and / or English) to the sounds spoken, those sounds timed on what the speech model heard
// (forced alignment), and the mouth shape for each. The model (public/vendor/lipsync/worker.mjs) gives, every 20 ms, how likely each
// sound of its list is. No browser code: tools/native-test/speech.test.js runs it alone.
import type { LipSync, OwnSound, Viseme } from "./mouth";

/** One spoken sound; `c`: the Hindi letter it is written with. */
export type Unit = { p: string; c?: string };
/** What the model heard: `count` moments of `size` log likelihoods each, and the time of every moment (seconds into the clip). */
export type Heard = { logp: Float32Array; size: number; count: number; times: Float64Array };
export type Timed = Unit & { from: number; to: number; score: number };

const ARPA: Record<string, string> = { AA: "ɑ", AE: "æ", AH: "ʌ", AO: "ɔ", AW: "aʊ", AY: "aɪ", B: "b", CH: "tʃ", D: "d", DH: "ð", EH: "ɛ", ER: "ɚ", EY: "eɪ", F: "f", G: "ɡ", HH: "h",
  IH: "ɪ", IY: "i", JH: "dʒ", K: "k", L: "l", M: "m", N: "n", NG: "ŋ", OW: "oʊ", OY: "ɔɪ", P: "p", R: "ɹ", S: "s", SH: "ʃ", T: "t", TH: "θ", UH: "ʊ", UW: "uː", V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ" };
const TWO_LETTERS: Record<string, string> = { sh: "ʃ", ch: "tʃ", th: "θ", ph: "f", ng: "ŋ", ee: "i", oo: "uː", ai: "aɪ", ou: "aʊ", aa: "ɑ", bh: "b", dh: "d", gh: "ɡ", kh: "k", jh: "dʒ" };
const ONE_LETTER: Record<string, string> = { a: "ʌ", b: "b", c: "k", d: "d", e: "ɛ", f: "f", g: "ɡ", h: "h", i: "i", j: "dʒ", k: "k", l: "l", m: "m", n: "n", o: "oʊ", p: "p", q: "k", r: "ɹ", s: "s", t: "t", u: "ʊ", v: "v", w: "w", x: "s", y: "j", z: "z" };
/** A word the dictionary does not hold (a name): its letters to sounds. */
function spelled(word: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < word.length;) {
    const two = TWO_LETTERS[word.slice(i, i + 2)];
    if (two) { out.push(two); i += 2; continue; }
    if (ONE_LETTER[word[i]]) out.push(ONE_LETTER[word[i]]);
    i += 1;
  }
  return out;
}

const CONSONANTS: Record<string, string> = { क: "k", ख: "k", ग: "ɡ", घ: "ɡ", ङ: "ŋ", च: "tʃ", छ: "tʃ", ज: "dʒ", झ: "dʒ", ञ: "n", ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n",
  प: "p", फ: "f", ब: "b", भ: "b", म: "m", य: "j", र: "r", ल: "l", व: "ʋ", श: "ʃ", ष: "ʃ", स: "s", ह: "h", ळ: "l" };
const VOWELS: Record<string, string> = { अ: "ʌ", आ: "a", इ: "i", ई: "i", उ: "u", ऊ: "u", ए: "e", ऐ: "ɛ", ओ: "o", औ: "ɔ", ऋ: "r", ऑ: "ɔ" };
/** A vowel sign and the letter it stands for. */
const SIGNS: Record<string, string> = { "ा": "आ", "ि": "इ", "ी": "ई", "ु": "उ", "ू": "ऊ", "े": "ए", "ै": "ऐ", "ो": "ओ", "ौ": "औ", "ृ": "ऋ", "ॉ": "ऑ" };
const NUKTA = "\u093c", HALANT = "\u094d";

export function hindiUnits(word: string): Unit[] {
  const units: Array<Unit & { vowel?: boolean; unwritten?: boolean }> = [];
  const c = [...word.normalize("NFD").replace(/ज्ञ/g, "ग्य")];
  for (let i = 0; i < c.length; i += 1) {
    const ch = c[i];
    if (CONSONANTS[ch]) {
      const dotted = c[i + 1] === NUKTA;
      if (dotted) i += 1;
      units.push({ p: dotted && (ch === "ड" || ch === "ढ") ? "r" : CONSONANTS[ch], c: dotted && (ch === "ड" || ch === "ढ") ? "र" : ch });
      const next = c[i + 1];
      if (SIGNS[next]) { units.push({ p: VOWELS[SIGNS[next]], c: SIGNS[next], vowel: true }); i += 1; }
      else if (next === HALANT) i += 1;
      else units.push({ p: "ʌ", c: "अ", vowel: true, unwritten: true });
    } else if (VOWELS[ch]) units.push({ p: VOWELS[ch], c: ch, vowel: true });
    else if (ch === "ं" || ch === "ँ") {
      const next = CONSONANTS[c[i + 1]];
      const p = next && "pbm".includes(next) ? "m" : next && "kɡ".includes(next) ? "ŋ" : "n";
      units.push({ p, c: p === "m" ? "म" : "न" });
    }
  }
  // The unwritten "a": silent at a word's end, and between two syllables that have their own vowel.
  if (units.length > 2 && units[units.length - 1].unwritten) units.pop();
  for (let i = units.length - 3; i > 1; i -= 1) {
    if (units[i].unwritten && units[i - 2].vowel && !units[i - 1].vowel && !units[i + 1].vowel && units[i + 2]?.vowel) units.splice(i, 1);
  }
  return units.map(({ p, c: letter }) => ({ p, c: letter }));
}

/** The dictionary file (public/vendor/lipsync/words.txt): "word SOUND SOUND …" a line. */
export function readWords(text: string): Map<string, string> {
  const words = new Map<string, string>();
  for (const line of text.split("\n")) { const gap = line.indexOf(" "); if (gap > 0) words.set(line.slice(0, gap), line.slice(gap + 1)); }
  return words;
}

/** The sounds of a script, in order. */
export function scriptUnits(script: string, words: Map<string, string>): Unit[] {
  const found = script.toLowerCase().replace(/[’‘]/g, "'").match(/[\u0900-\u0963\u0970-\u097f]+|[a-z']+/g) || [];
  return found.flatMap((word) => {
    if (/[\u0900-\u097f]/.test(word)) return hindiUnits(word);
    const plain = word.replace(/^'+|'+$/g, "");
    const known = words.get(plain);
    return (known ? known.split(" ").map((one) => ARPA[one]).filter(Boolean) : spelled(plain)).map((p) => ({ p }));
  });
}
/** Numbers written in digits have no sounds of their own here: the panel asks for them in words. */
export const hasDigits = (script: string) => /[0-9०-९]/.test(script);

/** Sounds the model may name in more than one way. */
const LIKE = [["ʌ", "ə", "ɐ", "a", "ɜ"], ["a", "aː", "ɑː", "ɑ", "ʌ", "ɐ"], ["ɑ", "ɑː", "a", "aː", "ɔ", "ɔː"], ["æ", "a", "ɛ"], ["i", "iː", "ɪ"], ["ɪ", "i", "ᵻ", "ə"], ["u", "uː", "ʊ"], ["ʊ", "u", "uː"], ["uː", "u", "ʊ", "ʉ"],
  ["e", "eː", "eɪ", "ɛ", "i", "ɪ"], ["ɛ", "e", "ɛː", "æ"], ["eɪ", "e", "eː"], ["o", "oː", "oʊ", "ɔ", "u", "uː"], ["oʊ", "o", "oː"], ["ɔ", "ɔː", "oː", "ɑː", "o"], ["r", "ɾ", "ɹ", "ɽ"], ["ɹ", "r", "ɾ", "ɚ", "ɑːɹ"], ["ʋ", "v", "w"],
  ["w", "ʋ", "v", "uː"], ["v", "ʋ", "w"], ["t", "t̪", "ʈ", "ɾ", "th"], ["d", "d̪", "ɖ", "ɾ", "ð"], ["k", "kh", "kʰ"], ["ɡ", "ɡʰ"], ["p", "ph", "pʰ"], ["f", "ph", "pʰ"], ["b", "bʰ"], ["dʒ", "dʑ", "tʃ"],
  ["tʃ", "tɕ", "tʃʰ"], ["ʃ", "ɕ", "ʂ"], ["ð", "d", "d̪", "θ"], ["θ", "t", "t̪", "ð", "th"], ["ɚ", "ɜː", "ə", "ɹ"], ["aɪ", "a", "ɑː"], ["aʊ", "a", "ɑː"], ["n", "ɳ", "ŋ"], ["l", "ɭ"], ["z", "s"], ["s", "z"]];

/** Every sound of the script laid on the moments it was spoken in: the likeliest path through them all, in order. */
export function align(heard: Heard, units: Unit[], vocab: Record<string, number>): Timed[] {
  const { logp, size, count, times } = heard, blank = vocab["<pad>"], N = units.length * 2 + 1;
  if (!units.length || count < units.length) return [];
  const names = units.map(({ p }) => {
    const all = LIKE.find((group) => group[0] === p) || [p];
    return all.map((one) => vocab[one]).filter((id) => id !== undefined);
  });
  const at = (t: number, j: number) => {
    if (j % 2 === 0) return logp[t * size + blank];
    let best = -30;
    for (const id of names[(j - 1) / 2]) best = Math.max(best, logp[t * size + id]);
    return best;
  };
  let before = new Float64Array(N).fill(-Infinity);
  before[0] = at(0, 0); before[1] = at(0, 1);
  // How many states back each step came from: 0, 1 or 2.
  const back = new Uint8Array(count * N);
  for (let t = 1; t < count; t += 1) {
    const now = new Float64Array(N).fill(-Infinity);
    const last = Math.min(N - 1, 2 * t + 1);
    for (let j = Math.max(0, N - 2 * (count - t) - 1); j <= last; j += 1) {
      let best = before[j], step = 0;
      if (j > 0 && before[j - 1] > best) { best = before[j - 1]; step = 1; }
      // A sound said twice in a row needs a gap between.
      if (j % 2 === 1 && j > 1 && before[j - 2] > best && units[(j - 1) / 2].p !== units[(j - 3) / 2].p) { best = before[j - 2]; step = 2; }
      if (best === -Infinity) continue;
      now[j] = best + at(t, j);
      back[t * N + j] = step;
    }
    before = now;
  }
  let j = before[N - 1] > before[N - 2] ? N - 1 : N - 2;
  const first = new Int32Array(units.length).fill(-1), final = new Int32Array(units.length).fill(-1), score = new Float64Array(units.length).fill(-30);
  for (let t = count - 1; t >= 0; t -= 1) {
    if (j % 2 === 1) { const u = (j - 1) / 2; first[u] = t; if (final[u] < 0) final[u] = t; score[u] = Math.max(score[u], at(t, j)); }
    j -= back[t * N + j];
  }
  const step = count > 1 ? times[1] - times[0] : 0.02;
  return units.map((unit, i) => ({ ...unit, from: times[Math.max(0, first[i])], to: times[Math.max(0, final[i])] + step, score: Math.exp(score[i]) }));
}

/** From here on a script counts as what is said (right ones reach 0.87 and more, wrong ones stay under 0.56). */
export const FITS = 0.65;
/** How well a script fits what was heard, 0…1: sounds that were really there. */
export const fits = (timed: Timed[]) => (timed.length ? timed.filter((one) => one.score > 0.1).length / timed.length : 0);

/** With no script: the sounds as the model names them. */
export function heardUnits(heard: Heard, vocab: Record<string, number>): Timed[] {
  const names: string[] = [];
  for (const [name, id] of Object.entries(vocab)) names[id] = name;
  const out: Timed[] = [], step = heard.count > 1 ? heard.times[1] - heard.times[0] : 0.02;
  let was = -1;
  for (let t = 0; t < heard.count; t += 1) {
    let best = 0;
    for (let i = 1; i < heard.size; i += 1) if (heard.logp[t * heard.size + i] > heard.logp[t * heard.size + best]) best = i;
    const name = names[best] || "";
    if (best === was && out.length) { if (!name.startsWith("<")) out[out.length - 1].to = heard.times[t] + step; }
    else if (name && !name.startsWith("<")) out.push({ p: name, from: heard.times[t], to: heard.times[t] + step, score: Math.exp(heard.logp[t * heard.size + best]) });
    was = best;
  }
  return out;
}

const SHAPE: Record<string, string> = { m: "M", p: "B", b: "B", f: "F", v: "F", "ʋ": "F", w: "W-Oo", u: "W-Oo", "ʊ": "W-Oo", "ʉ": "W-Oo", o: "Oh", "ɔ": "Oh", a: "Ah", "ɑ": "Ah", "æ": "Ah", i: "Ee", "ɪ": "Ee", "ᵻ": "Ee", j: "Ee", e: "Ee", "ɛ": "Ee",
  "ʌ": "Uh", "ə": "Uh", "ɐ": "Uh", "ɜ": "Uh", "ɚ": "R", r: "R", "ɹ": "R", "ɾ": "D", "ɽ": "R", l: "L", "ɭ": "L", "θ": "Th", "ð": "Th", s: "S", z: "S", "ʃ": "S", "ʒ": "S", "ɕ": "S", "ʂ": "S", "tʃ": "S", "dʒ": "S", "tɕ": "S", "dʑ": "S" };
/** Two-part vowels show both parts. */
const GLIDES: Record<string, [string, string]> = { "aɪ": ["Ah", "Ee"], "aʊ": ["Ah", "W-Oo"], "oʊ": ["Oh", "W-Oo"], "ɔɪ": ["Oh", "Ee"] };
const TH_LETTERS = "थदध";
/** The mouth shape(s) of a sound; null: "h", which takes the shape of what follows. */
function shapes({ p, c }: Unit): string[] | null {
  if (c && TH_LETTERS.includes(c)) return ["Th"];
  if (GLIDES[p]) return GLIDES[p];
  if (p === "h" || p === "ɦ") return null;
  // A sound the model names more finely ("t̪", "iː", "ɑːɹ"): its first part.
  return [SHAPE[p] || SHAPE[p.slice(0, 2)] || SHAPE[p[0]] || "D"];
}

/** Sounds meant by letters the user gave a sound of their own. */
const MEANT: Record<string, string[]> = { a: ["a", "aː", "ɑ", "ɑː", "æ"], e: ["e", "eː", "ɛ", "eɪ"], i: ["i", "iː", "ɪ"], o: ["o", "oː", "ɔ", "ɔː", "oʊ"], u: ["u", "uː", "ʊ"], ee: ["i", "iː"], oo: ["u", "uː", "ʊ"], th: ["θ", "ð"], r: ["r", "ɹ", "ɾ", "ɚ"],
  t: ["t", "ʈ", "t̪"], d: ["d", "ɖ", "d̪"], w: ["w"], v: ["v", "ʋ"], c: ["k"], z: ["z"], zh: ["ʒ"], थ: ["θ", "t̪"], द: ["ð", "d̪"], ध: ["ð", "d̪"], फ: ["f"], र: ["r", "ɹ", "ɚ"] };
type OwnRule = { id: string; letters: Set<string>; sounds: Set<string> };
function ownRules(own: OwnSound[] | undefined): OwnRule[] {
  return (own || []).map(({ id, letters }) => {
    const rule: OwnRule = { id, letters: new Set(), sounds: new Set() };
    for (const token of letters.normalize("NFC").toLowerCase().split(/[\s,;/·]+/).filter(Boolean)) {
      if (/[\u0900-\u097f]/.test(token)) {
        const letter = SIGNS[token] || token[0];
        rule.letters.add(letter);
        for (const p of MEANT[letter] || [CONSONANTS[letter] || VOWELS[letter]]) if (p) rule.sounds.add(p);
      } else {
        const sounds = MEANT[token] || (spelled(token).length === 1 ? spelled(token) : []);
        sounds.forEach((p) => rule.sounds.add(p));
      }
    }
    return rule;
  }).filter((rule) => rule.letters.size || rule.sounds.size);
}
/** The user's own sound for this one, if any: by the letter it is written with in Hindi, else by how it sounds. */
function ownFor(rules: OwnRule[], unit: Unit): string | null {
  const byLetter = unit.c ? rules.find((rule) => rule.letters.has(unit.c!)) : undefined;
  if (byLetter) return byLetter.id;
  // Written in Hindi: another letter's rule is not for it (च is not छ), only a rule given in English letters.
  return rules.find((rule) => rule.sounds.has(unit.p) && !(unit.c && rule.letters.size && [...rule.letters].some((letter) => CONSONANTS[letter] === unit.p || VOWELS[letter] === unit.p)))?.id || null;
}

const CLOSED = new Set(["M", "B", "F"]);
/** No shape shows for one frame only: closed lips and F take a second frame, any other joins the shape before it. */
function steady(frames: Viseme[]): Viseme[] {
  const run = (i: number) => { let a = i, b = i; while (a > 0 && frames[a - 1] === frames[i]) a -= 1; while (b < frames.length - 1 && frames[b + 1] === frames[i]) b += 1; return b - a + 1; };
  for (let i = 1; i < frames.length - 1; i += 1) {
    if (run(i) > 1) continue;
    if (!CLOSED.has(frames[i])) { frames[i] = frames[i - 1]; continue; }
    const after = run(i + 1), prior = run(i - 1);
    if (after >= prior && after > 1) frames[i + 1] = frames[i]; else if (prior > 1) frames[i - 1] = frames[i]; else frames[i + 1] = frames[i];
  }
  return frames;
}

/**
 * The line(s) of a whole script that are spoken in a sound: the line that fits best, with the lines after it while they fit too. Null when none does.
 * "Name: …" at a line's start is who speaks it, not spoken. `list`: scriptLines(). `after`: the lines before it are spoken already; of lines
 * that say the same ("हाँ" by one, "हाँ" by the other) the first from there on is taken.
 */
export function findLine(heard: Heard, list: ScriptLine[], words: Map<string, string>, vocab: Record<string, number>, after = 0): { from: number; to: number; fit: number } | null {
  let best: { from: number; to: number; fit: number } | null = null;
  const fitOfLines = (from: number, to: number) => {
    const units = scriptUnits(list.slice(from, to).map((one) => one.text).join(" "), words);
    // A line far too long for the sound (over 25 sounds a second) cannot be in it.
    return !units.length || units.length > heard.count * 0.5 ? 0 : fits(align(heard, units, vocab));
  };
  // One recording of the whole script (every line of it is there).
  const whole = list.length > 1 ? turnsOf(heard, list, words, vocab) : null;
  if (whole?.turns.every((turn) => !turn || turn.fit >= 0.5)) return { from: 0, to: list.length, fit: fits(whole.timed) };
  list.forEach((_, i) => { const fit = fitOfLines(i, i + 1), better = fit - (best?.fit ?? 0); if (fit >= FITS && (better > 1e-6 || (better > -1e-6 && i >= after && best!.from < after))) best = { from: i, to: i + 1, fit }; });
  const found = best as { from: number; to: number; fit: number } | null;
  if (!found) return null;
  const grow = (from: number, to: number) => { const fit = from >= 0 && to <= list.length ? fitOfLines(from, to) : 0; if (fit < Math.max(FITS, found.fit - 0.12)) return false; Object.assign(found, { from, to }); return true; };
  while (grow(found.from, found.to + 1));
  while (grow(found.from - 1, found.to));
  return found;
}
export type ScriptLine = { who: string; text: string };
/** A whole script's spoken lines. */
export const scriptLines = (script: string): ScriptLine[] => script.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
  const named = line.match(/^([^:："“]{1,30})[:：]\s*(.*)$/);
  return named ? { who: named[1].trim(), text: named[2].trim() } : { who: "", text: line };
}).filter((one) => /[\p{L}]/u.test(one.text));

/** Who speaks each line: a line with no name goes on with who spoke before it. */
export const withSpeakers = (list: ScriptLine[]): ScriptLine[] => { let who = ""; return list.map((line) => { who = line.who || who; return { ...line, who }; }); };
/** A name's consonants as they sound, first word only: टीटू and Titu have the same. */
function bones(name: string): string {
  const word = name.trim().toLowerCase().split(/\s+/)[0] || "";
  const sounds = /[\u0900-\u097f]/.test(word) ? hindiUnits(word).map((one) => one.p) : spelled(word.replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1"));
  const alike: Record<string, string> = { "ʋ": "v", w: "v", "ɹ": "r", "ɚ": "r", "ʃ": "s", z: "s", "θ": "t", "ð": "d", "ŋ": "n" };
  return sounds.filter((one) => !/^[aeiouɑæʌɐəɛɪʊɔ]/.test(one)).map((one) => alike[one] || one).join(" ");
}
/** How well two names agree: 3 the same, 2 the same first word, 1 one written in Hindi and the other in English letters, 0 not. */
export function nameFit(a: string, b: string): number {
  const [p, q] = [a, b].map((name) => name.trim().toLowerCase()), hindi = (name: string) => /[\u0900-\u097f]/.test(name);
  if (!p || !q) return 0;
  if (p === q) return 3;
  if (p.split(/\s+/)[0] === q.split(/\s+/)[0]) return 2;
  return hindi(p) !== hindi(q) && bones(p) !== "" && bones(p) === bones(q) ? 1 : 0;
}

/** When a line is spoken (seconds into the sound), and how well it fits there. */
export type Turn = { from: number; to: number; fit: number };
/** Every line of `list`, spoken in this order in one sound; null: they are not what is said in it. */
export function turnsOf(heard: Heard, list: ScriptLine[], words: Map<string, string>, vocab: Record<string, number>): { timed: Timed[]; turns: Array<Turn | null> } | null {
  const units = list.map((line) => scriptUnits(line.text, words)), all = units.flat();
  if (!all.length || all.length > heard.count * 0.5) return null;
  const timed = align(heard, all, vocab);
  if (fits(timed) < FITS) return null;
  let at = 0;
  return { timed, turns: units.map((own) => { const mine = timed.slice(at, (at += own.length)); return mine.length ? { from: mine[0].from, to: mine[mine.length - 1].to, fit: fits(mine) } : null; }) };
}
/** The stretches (seconds) that belong to the lines marked `mine`: each from its first sound to the first of the next line. */
export function stretches(turns: Array<Turn | null>, mine: boolean[]): Array<[number, number]> {
  const spoken = turns.flatMap((turn, i) => (turn ? [{ from: turn.from, mine: mine[i] }] : []));
  return spoken.flatMap((turn, i): Array<[number, number]> => (turn.mine ? [[i ? turn.from : 0, spoken[i + 1]?.from ?? Infinity]] : []));
}

/** The mouth shape on every frame of the clip. `loudness`: of each frame; quiet frames close the mouth. */
export function mouthFramesOf(timed: Timed[], loudness: ArrayLike<number>, fps: number, own?: OwnSound[]): Viseme[] {
  const n = loudness.length, frames: Viseme[] = Array.from({ length: n }, () => "Neutral"), rules = ownRules(own);
  const levels = Array.from(loudness).sort((a, b) => a - b), peak = levels[Math.floor(n * 0.95)] || 0;
  timed.forEach((unit, i) => {
    const next = i + 1 < timed.length ? timed[i + 1].from : n / fps;
    const end = Math.min(next, Math.max(unit.to, unit.from + 0.3));
    const mine = ownFor(rules, unit), following = timed[i + 1];
    const shape = mine ? [mine] : shapes(unit) || (following && ((ownFor(rules, following) && [ownFor(rules, following)!]) || shapes(following))) || ["Uh"];
    const a = Math.round(unit.from * fps), b = Math.max(a + 1, Math.round(end * fps));
    const silent = unit.p === "h" ? 1 : shape.length;
    for (let f = a; f < b && f < n; f += 1) {
      if (loudness[f] <= peak * 0.06 && !CLOSED.has(shape[0]) && f > a + 1) continue;
      frames[f] = shape[silent > 1 && f >= a + (b - a) / 2 ? 1 : 0];
    }
  });
  return steady(frames);
}

/** The mouth track with a clip's shapes put in from frame `start` on: what was there under the clip goes, the rest stays. `sizes`: how loud each frame's shape is. */
export function putFrames(keys: LipSync["keys"], frames: Viseme[], start: number, fps: number, sizes?: number[]): LipSync["keys"] {
  const ms = (frame: number) => Math.round((frame / fps) * 1000), from = ms(start), to = ms(start + frames.length);
  const made: LipSync["keys"] = [];
  frames.forEach((sound, i) => { if (!i || sound !== frames[i - 1]) made.push(sizes?.[i] ? [ms(start + i), sound, sizes[i]] : [ms(start + i), sound]); });
  const outside = keys.filter(([at]) => at < from - 2 || at > to + 2);
  // The mouth closes where the clip ends.
  if (made.length && made[made.length - 1][1] !== "Neutral") made.push([to, "Neutral"]);
  return [...outside, ...made].sort((a, b) => a[0] - b[0]);
}
