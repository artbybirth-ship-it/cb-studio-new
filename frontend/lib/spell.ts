/**
 * British English spelling for every text box of CB Studio (components/SpellAssist shows it).
 *
 * public/vendor/spell/en-gb.txt is SCOWL's en_GB-ise Hunspell dictionary (dictionary-en-gb 3.0.0, MIT and BSD: LICENSE.txt beside it)
 * with every word form written out; after the line "#us" come the American spellings ("color"), which are never flagged and never
 * suggested. Words the user adds (lib/memory) and words of what is open (character names, the symbols and layers of a file: knowWords)
 * are never flagged either. Short words, codes ("07BH", "SR") and anything with a digit are left alone.
 */

let lower: Set<string> | null = null; // every accepted word, lower case
let suggestable: Map<string, string> | null = null; // British words: lower case → as the dictionary writes it
let sorted: string[] = []; // British words, lower case, sorted (for "is this the start of a word?")
let loading: Promise<void> | null = null;
const own = new Set<string>();
const known = new Map<string, Set<string>>();

/** Loads the dictionary once (about 1.2 MB, cached by the browser). */
export function loadSpelling(): Promise<void> {
  if (!loading) loading = fetch("/vendor/spell/en-gb.txt").then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status))))).then((text) => {
    const all = new Set<string>(), gb = new Map<string, string>();
    let us = false;
    for (const line of text.split("\n")) {
      const word = line.trim();
      if (!word) continue;
      if (word === "#us") { us = true; continue; }
      const key = word.toLowerCase();
      all.add(key);
      // "Polish" and "polish": the plain one wins.
      if (!us && (!gb.has(key) || word === key)) gb.set(key, word);
    }
    lower = all;
    suggestable = gb;
    sorted = [...gb.keys()].sort();
  }).catch(() => { loading = null; });
  return loading;
}
export const spellingReady = () => Boolean(lower);

const WORD = /[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'’]*/g;
/** The words of a text and where they are. */
export function wordsOf(text: string): Array<{ start: number; end: number; word: string }> {
  const out: Array<{ start: number; end: number; word: string }> = [];
  for (const match of text.matchAll(WORD)) {
    let word = match[0];
    while (/['’]$/.test(word)) word = word.slice(0, -1);
    const start = match.index ?? 0;
    // Part of something with digits ("Symbol22", "07BH"): not a word.
    if (/\d/.test(text[start - 1] || "") || /\d/.test(text[start + match[0].length] || "")) continue;
    if (word) out.push({ start, end: start + word.length, word });
  }
  return out;
}

const split = (text: string) => wordsOf(text).map((one) => one.word.toLowerCase().replace(/’/g, "'"));
/** Words the user added to the dictionary. */
export function addOwnWords(words: Iterable<string>) { for (const word of words) for (const one of split(word)) own.add(one); }
/** Words of something open (`group` replaces what that group knew before): never flagged. */
export function knowWords(group: string, texts: Iterable<string>) {
  const set = new Set<string>();
  for (const text of texts) for (const one of split(text)) set.add(one);
  known.set(group, set);
}

/** Spelt right, or not a word to check. */
export function isKnown(word: string): boolean {
  if (!lower) return true;
  const plain = word.replace(/’/g, "'");
  if (plain.length <= 2 || /^[A-Z]{2,5}s?$/.test(plain)) return true;
  const key = plain.toLowerCase();
  if (lower.has(key) || own.has(key)) return true;
  // A word of the file or a character's name, unless it is one letter off a real word (a layer called "Left_eyebacll" is still a typo).
  for (const set of known.values()) if (set.has(key)) return !nearWord(key);
  // "arm's", "Wrist's".
  if (/'s$/.test(key) && lower.has(key.slice(0, -2))) return true;
  return false;
}

const near = new Map<string, boolean>();
function nearWord(key: string): boolean {
  if (!suggestable) return false;
  let found = near.get(key);
  if (found === undefined) {
    const one = new Set<string>();
    edits(key, one);
    found = [...one].some((w) => w !== key && suggestable!.has(w) && w.length > 2);
    near.set(key, found);
  }
  return found;
}

/** The start of a longer word ("shoul"): someone may still be typing it. */
export function startsAWord(word: string): boolean {
  const key = word.toLowerCase();
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < key) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < Math.min(sorted.length, lo + 2); i += 1) if (sorted[i] !== key && sorted[i].startsWith(key)) return true;
  return false;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz'";
const VOWELS = new Set("aeiouy");
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const NEAR = new Map<string, Set<string>>();
ROWS.forEach((row, r) => [...row].forEach((ch, c) => {
  const set = new Set<string>();
  for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, -1], [1, 0]]) { const other = ROWS[r + dr]?.[c + dc]; if (other) set.add(other); }
  NEAR.set(ch, set);
}));

function edits(word: string, into: Set<string>) {
  for (let i = 0; i <= word.length; i += 1) {
    const a = word.slice(0, i), b = word.slice(i);
    if (b) into.add(a + b.slice(1));
    if (b.length > 1) into.add(a + b[1] + b[0] + b.slice(2));
    for (const ch of LETTERS) { if (b) into.add(a + ch + b.slice(1)); into.add(a + ch + b); }
  }
}

/** A typing distance: like letters swapped (vowels, keys side by side, doubled letters, two letters the other way round) cost less. */
function cost(a: string, b: string): number {
  const sub = (x: string, y: string) => (x === y ? 0 : VOWELS.has(x) && VOWELS.has(y) ? 0.6 : NEAR.get(x)?.has(y) ? 0.7 : 1);
  const indel = (s: string, i: number) => (s[i] === s[i - 1] || s[i] === s[i + 1] ? 0.5 : 1);
  const d: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i += 1) d[i][0] = d[i - 1][0] + indel(a, i - 1);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = d[0][j - 1] + indel(b, j - 1);
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) {
    d[i][j] = Math.min(d[i - 1][j] + indel(a, i - 1), d[i][j - 1] + indel(b, j - 1), d[i - 1][j - 1] + sub(a[i - 1], b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 0.6);
  }
  return d[a.length][b.length];
}
const letters = (s: string) => [...s].sort().join("");

/** Up to `max` corrections, best first, written with the word's capitals ("Sleave" → "Sleeve", "SLEAVE" → "SLEEVE"). */
export function suggest(word: string, max = 4): string[] {
  if (!suggestable) return [];
  const key = word.toLowerCase().replace(/’/g, "'");
  const one = new Set<string>();
  edits(key, one);
  const found = new Set<string>([...one].filter((w) => suggestable!.has(w)));
  if (key.length >= 3 && key.length <= 14) {
    const two = new Set<string>();
    for (const w of one) {
      two.clear();
      edits(w, two);
      for (const x of two) if (suggestable.has(x)) found.add(x);
    }
  }
  found.delete(key);
  const same = letters(key);
  const ranked = [...found].map((w) => {
    const form = suggestable!.get(w)!;
    let score = cost(key, w);
    // The right letters in the wrong order ("coulor"): that word first.
    if (letters(w) === same) score = Math.min(score - 0.5, 0.9);
    if (w[0] !== key[0]) score += 0.6;
    if (form !== w) score += 0.3; // a name ("Sleaford") after a word
    if (w.includes("'")) score += 0.4;
    return { form, score, gap: Math.abs(w.length - key.length) };
  }).sort((a, b) => a.score - b.score || a.gap - b.gap || a.form.localeCompare(b.form));
  const caps = word.length > 1 && word === word.toUpperCase(), first = word[0] !== word[0].toLowerCase();
  const out: string[] = [];
  for (const { form } of ranked) {
    const shown = caps ? form.toUpperCase() : first ? form[0].toUpperCase() + form.slice(1) : form;
    if (!out.includes(shown)) out.push(shown);
    if (out.length >= max) break;
  }
  return out;
}
