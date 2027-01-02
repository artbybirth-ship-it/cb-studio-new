/**
 * Script to storyboard (2027-01-01): a pasted script to scenes, speakers, poses, spots and times, by fixed rules (no AI, offline).
 * Pure: no browser, no React. The window that shows and corrects it: components/smart/StoryboardDialog.tsx.
 */
import { nameFit } from "../lipsync/speech";
import { usualSpots, type BackgroundSetup, type PoseSetup, type Side, type Spot, type Walk } from "./setup";

/** One line of the script. `pose`: as written; `action`: what stood in brackets ("walks in"); `together`: said with the line before it. */
export type ScriptLine = { who: string; pose: string; text: string; action: string; together: boolean };
export type ScriptScene = { title: string; notes: string[]; lines: ScriptLine[] };
export type Script = { scenes: ScriptScene[]; /** What could not be used. */ unused: string[] };

const SCENE = /^(?:scene|सीन|दृश्य)(?![a-z])\s*(?:no\.?\s*)?[\d०-९]*\s*[:.\-–—,)]*\s*(.*)$/i;
const PLACE = /^(?:location|place|background|bg|jagah|जगह|स्थान)$/i;
const ASIDE = /^(?:title|time|samay|note|music|sound|sfx|written by|author|duration|characters?|cast)$/i;
const unstar = (text: string) => text.replace(/[*_`]{1,3}/g, "").replace(/\s+/g, " ").trim();

/** The first colon that is not in brackets. */
function colonAt(line: string): number {
  let depth = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === "(" || line[i] === "[") depth += 1;
    else if (line[i] === ")" || line[i] === "]") depth = Math.max(0, depth - 1);
    else if ((line[i] === ":" || line[i] === "：") && !depth) return i;
  }
  return -1;
}
/** "Titu (Titu 14 (making tea)) [happy]" → its name, what is in round brackets, what is in square ones. */
function headOf(head: string) {
  const square = [...head.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]).join(", ");
  const rest = head.replace(/\[[^\]]*\]/g, " "), open = rest.indexOf("("), close = rest.lastIndexOf(")");
  return { name: (open < 0 ? rest : rest.slice(0, open)).trim(), pose: open >= 0 && close > open ? rest.slice(open + 1, close).trim() : "", action: square.trim() };
}
/** What is said, and what is only done (in brackets). */
function saidOf(text: string) {
  const actions: string[] = [];
  const said = text.replace(/\[([^\]]*)\]|\(([^)]*)\)/g, (_all, a, b) => { actions.push(String(a ?? b).trim()); return " "; });
  return { text: said.replace(/\bthe end\b[.!]?\s*$/i, "").replace(/\s+/g, " ").trim(), action: actions.filter(Boolean).join(", ") };
}
const namesOf = (who: string) => who.split(/\s*(?:,|&|\+|\/|\band\b|\baur\b|\sऔर\s)\s*/i).map((name) => name.trim()).filter(Boolean);

/** `isName`: whether a line that stands alone is one of the library's characters (a name above its dialogue). */
export function readScript(source: string, isName: (name: string) => boolean): Script {
  const script: Script = { scenes: [], unused: [] };
  const scene = () => { if (!script.scenes.length) script.scenes.push({ title: "", notes: [], lines: [] }); return script.scenes[script.scenes.length - 1]; };
  /** The line that text on the next row still belongs to. */
  let open: ScriptLine[] | null = null, alone: ReturnType<typeof headOf> | null = null;
  const add = (who: string, pose: string, text: string, action: string) => {
    const said = saidOf(text), names = namesOf(who), poses = names.length > 1 ? pose.split(/\s*,\s*/) : [pose];
    const lines = names.map((name, i): ScriptLine => ({
      who: name, pose: (poses.length === names.length ? poses[i] : names.length > 1 ? "" : pose).trim(), text: said.text, action: [action, said.action].filter(Boolean).join(", "), together: i > 0,
    }));
    if (lines[0] && /\b(?:together|saath)\b|साथ/i.test(lines[0].action) && names.length === 1 && scene().lines.length) lines[0].together = true;
    scene().lines.push(...lines);
    open = lines;
  };
  for (const raw of source.split(/\r?\n/)) {
    if (!raw.trim()) { open = null; if (alone) script.unused.push(alone.name); alone = null; continue; }
    // A table: copied from a page (tabs) or as Markdown (|): number, character, pose, dialogue.
    const piped = /^\s*\|.*\|\s*$/.test(raw);
    if (piped || raw.includes("\t")) {
      let cells = (piped ? raw.trim().slice(1, -1).split("|") : raw.split("\t")).map(unstar);
      if (cells.every((cell) => /^[\s:-]*$/.test(cell))) continue;
      if (/^(?:\d+|#)?[.)]?$/.test(cells[0])) cells = cells.slice(1);
      if (/^(?:character|name|speaker)$/i.test(cells[0] || "")) continue;
      if (cells.length >= 2 && cells[0]) { const head = headOf(cells[0]); add(head.name, cells.length > 2 ? cells[1] : head.pose, cells.slice(cells.length > 2 ? 2 : 1).join(" "), head.action); continue; }
    }
    const slanted = /^\s*(\*|_)(?!\1).*[^*_]\1\s*$/.test(raw), line = unstar(raw.replace(/^\s*(?:#{1,6}\s+|>\s*|[-•]\s+|\d+[.)]\s+)/, ""));
    if (!line || /^[-=–—\s]+$/.test(line)) { open = null; continue; }
    const heading = SCENE.exec(line) || (/^(?:int|ext)\b[./\s]/i.test(line) ? [line, line] : null);
    if (heading) { script.scenes.push({ title: heading[1].trim(), notes: [], lines: [] }); open = null; alone = null; continue; }
    const at = colonAt(line), head = at > 0 ? headOf(line.slice(0, at)) : null;
    if (head && head.name.length <= 60 && head.name.split(/\s+/).length <= 8 && !/[!?।]/.test(head.name)) {
      const rest = line.slice(at + 1).trim();
      alone = null;
      if (PLACE.test(head.name)) { const now = scene(); now.title = now.title ? `${now.title}, ${rest}` : rest; open = null; continue; }
      if (ASIDE.test(head.name)) { script.unused.push(line); open = null; continue; }
      add(head.name, head.pose, rest, head.action);
      continue;
    }
    if (slanted || /^[([].*[)\]]$/.test(line)) {
      // On a speaker's own line: what that speaker does; else about the scene.
      if (alone) alone.action = [alone.action, line.replace(/^[([]|[)\]]$/g, "")].filter(Boolean).join(", ");
      else if (script.scenes.length) scene().notes.push(line.replace(/^[([]|[)\]]$/g, ""));
      else script.unused.push(line);
      continue;
    }
    if (alone) { add(alone.name, alone.pose, line, alone.action); alone = null; continue; }
    const own = headOf(line);
    if (own.name && own.name.split(/\s+/).length <= 2 && isName(own.name)) { alone = own; open = null; continue; }
    if (open) {
      const more = saidOf(line);
      for (const one of open as ScriptLine[]) { one.text = `${one.text} ${more.text}`.trim(); one.action = [one.action, more.action].filter(Boolean).join(", "); }
      continue;
    }
    script.unused.push(line);
  }
  script.scenes = script.scenes.filter((one) => one.lines.length);
  return script;
}

// ---------------------------------------------------------------- who, where

/** The library character a name of the script is ("" when none). */
export function characterOf(name: string, characters: { id: string; name: string }[]): string {
  let best = "", most = 0;
  for (const one of characters) { const fit = nameFit(name, one.name); if (fit > most) { most = fit; best = one.id; } }
  return best;
}

const plain = (text: string) => text.toLowerCase().replace(/3\s*[/⁄]\s*4|¾/g, "34").replace(/\b34\s*th\b/g, "34").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** The background a scene's title (or its notes) names: the longest name found. */
export function pictureOf<T extends { name: string }>(scene: ScriptScene, pictures: T[]): T | undefined {
  const squeezed = (text: string) => plain(text).replace(/ /g, "");
  for (const text of [scene.title, ...scene.notes]) {
    const inside = squeezed(text);
    const found = pictures.filter((one) => squeezed(one.name).length > 2 && inside.includes(squeezed(one.name))).sort((a, b) => squeezed(b.name).length - squeezed(a.name).length)[0];
    if (found) return found;
  }
  return undefined;
}

/** Where each character of a scene stands: as its notes say ("Titu on the left"), the others spread over the spots that are left. */
export function spotsFor(setup: BackgroundSetup, notes: string[], cast: { id: string; names: string[] }[], chosen: Record<string, string> = {}): Record<string, Spot> {
  const across = [...setup.spots].sort((a, b) => a.x - b.x), out: Record<string, Spot> = {};
  if (!across.length) return out;
  const taken = new Set<string>();
  const take = (id: string, spot: Spot | undefined) => { if (spot && !out[id]) { out[id] = spot; taken.add(spot.id); } };
  for (const one of cast) take(one.id, across.find((spot) => spot.id === chosen[one.id]));
  for (const part of notes.flatMap((note) => note.split(/[.,;।]|\band\b|\baur\b/i))) {
    const words = plain(part).split(" ");
    const who = cast.find((one) => one.names.some((name) => words.includes(plain(name).split(" ")[0])));
    const free = across.filter((spot) => !taken.has(spot.id));
    if (!who || out[who.id] || !free.length) continue;
    if (/\bleft\b|\bbaay?e|बाएं|बाएँ/i.test(part)) take(who.id, free[0]);
    else if (/\bright\b|\bdaa?y?e|दाएं|दाएँ/i.test(part)) take(who.id, free[free.length - 1]);
    else if (/\bcent(?:re|er)\b|\bmiddle\b|\bbeech\b|बीच/i.test(part)) take(who.id, [...free].sort((a, b) => Math.abs(a.x - 0.5) - Math.abs(b.x - 0.5))[0]);
  }
  const rest = cast.filter((one) => !out[one.id]), free = across.filter((spot) => !taken.has(spot.id));
  const spread = usualSpots(free.length ? free : across, rest.length);
  rest.forEach((one, i) => { out[one.id] = spread[i]; });
  return out;
}

// ---------------------------------------------------------------- poses

/** `walk`: how it walks, when it is a walking pose (measured). */
export type Pose = { id: string; name: string; walk?: Walk | null } & PoseSetup;

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** The same word: written the same, one the start of the other ("walk", "walking"), or with a slip or two ("annyoed"). */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a) || (Math.min(a.length, b.length) >= 6 && distance(a, b) <= 2)));
/** A pose name's words, without the character's code at its end ("Angry 07SR"). */
const poseWords = (name: string) => plain(name).split(" ").filter((word, i) => word && !(i > 0 && /^\d{1,2}[a-z]{2}$/.test(word)));

/** The pose a name in the script means; of several that fit as well, `first` when it is one of them. */
export function findPose(written: string, poses: Pose[], first = ""): string {
  const bare = written.replace(/\([^)]*\)/g, " ").trim() || written;
  const same = poses.find((one) => plain(one.name) === plain(bare) || plain(one.name) === plain(written));
  if (same) return same.id;
  const words = poseWords(bare);
  if (!words.length) return "";
  let best = "", most = 0;
  for (const one of poses) {
    const own = poseWords(one.name);
    const asked = words.every((word) => own.some((other) => sameWord(word, other))), had = own.length > 0 && own.every((word) => words.some((other) => sameWord(word, other)));
    const score = asked && had ? 100 : asked ? 60 - (own.length - words.length) : had ? 40 + own.length : 0;
    if (score > most || (score && score === most && one.id === first)) { most = score; best = one.id; }
  }
  return best;
}

export const walksIn = (line: Pick<ScriptLine, "action">) => /\b(?:walks?|comes?|runs?) in\b|\benters?\b|\baat[ai]\b|आत[ाी]/i.test(line.action);
export const walksAway = (line: Pick<ScriptLine, "action">) => /\b(?:walks?|goes|runs?) (?:away|out|off)\b|\bexits?\b|\bleaves?\b|\bjaat[ai]\b|जात[ाी]/i.test(line.action);

/** The side a character comes in from or goes out to, when the script says so: on the line itself, else in the scene's notes. */
export function sideOf(line: Pick<ScriptLine, "who" | "action">, notes: string[]): Side | undefined {
  const side = (text: string): Side | undefined => (/\bleft\b|\bbaay?e|बाएं|बाएँ/i.test(text) ? "left" : /\bright\b|\bdaa?y?e|दाएं|दाएँ/i.test(text) ? "right" : undefined);
  const first = plain(line.who).split(" ")[0], moving = (text: string) => /\b(?:walk|come|enter|run|go|leave|exit)/i.test(text);
  const own = line.action.split(/[,;]/).filter(moving).map(side).find(Boolean);
  return own || (walksIn(line) ? notes.flatMap((note) => note.split(/[.;।]/)).filter((part) => plain(part).split(" ").includes(first) && /\b(?:walks?|comes?|runs?) in\b|\benters?\b/i.test(part)).map(side).find(Boolean) : undefined);
}
/** The pose a character comes in or goes out with: the line's own when it walks, else one of its walking poses. */
export function walkPose(pose: string, poses: Pose[], out: boolean): Pose | undefined {
  const walks = poses.filter((one) => one.walk && one.kind !== "face"), back = (one: Pose) => /back/i.test(one.name), named = walks.filter((one) => one.kind === "walking"), turned = (one: Pose) => /34/.test(plain(one.name));
  const own = walks.find((one) => one.id === pose);
  if (own) return own;
  return out ? named.find(back) || named[0] || walks[0] : named.find((one) => !back(one) && turned(one)) || named.find((one) => !back(one)) || walks.find((one) => !back(one));
}

/** What a line says → the pose whose name fits it. */
const MOODS: Array<[RegExp, RegExp]> = [
  [/\bnamast|\bnamask|\bpranam|\bdhanyav|\bthank|\bshukriya|नमस्|प्रणाम|धन्यवाद|शुक्रिया/i, /namast/i],
  [/\b(?:ha){2,}|\b(?:he){2,}|हा\s*हा/i, /laugh|giggl|happy/i],
  [/\bbachao|\bhelp\b|\bbhoot\b|बचाओ|भूत/i, /fright|scare|afraid/i],
  [/\bsorry\b|\bmaaf|\bafsos|\bdukh|माफ|अफसोस|दुख/i, /sad/i],
  [/\bchup\b|\bshut up|\bgussa|\bbadtameez|चुप|गुस्सा/i, /angry/i],
  [/\bidea\b|\bplan hai\b|\btarkeeb|आइडिया|तरकीब/i, /idea/i],
  [/\bshab+aa?sh|\bwa+h\b|\bbadh?iya|\bbahut achh?a|शाबाश|वाह|बढ़िया/i, /thumb/i],
  [/^\s*(?:hello|haan ji|हेलो|हैलो)\b/i, /phone/i],
  [/^\s*(?:hi|hey)\b/i, /\bhi\b/i],
  [/[?？]\s*$/, /confus/i],
];

/** The pose a character talks in: three-quarter when others are there to talk to, else to the front. */
export function talkPose(poses: Pose[], others: boolean): string {
  const standing = poses.filter((one) => one.kind === "standing"), talking = standing.filter((one) => /talk/i.test(one.name) && !/phone/i.test(one.name));
  return (talking.find((one) => (one.faces !== "front") === others) || talking[0] || standing[0] || poses[0])?.id || "";
}
/** A line's pose: the one written, else one that fits what is done or said, else talking. `missing`: a pose was written that is not there. */
export function poseFor(line: ScriptLine, poses: Pose[], others: boolean): { pose: string; missing: boolean } {
  const usable = poses.filter((one) => one.kind !== "face"), talk = talkPose(usable, others);
  const written = line.pose ? findPose(line.pose, usable, talk) : "";
  if (written) return { pose: written, missing: false };
  const walks = usable.filter((one) => one.kind === "walking"), back = (one: Pose) => /back/i.test(one.name), turned = (one: Pose) => /34/.test(plain(one.name));
  let pose = "";
  if (walksAway(line)) pose = (walks.find(back) || walks[0])?.id || "";
  else if (walksIn(line)) pose = (walks.find((one) => !back(one) && turned(one)) || walks.find((one) => !back(one)))?.id || "";
  else if (line.action) pose = findPose(line.action, usable, talk);
  if (!pose) for (const [said, named] of MOODS) if (said.test(line.text)) { pose = usable.find((one) => named.test(one.name))?.id || ""; if (pose) break; }
  return { pose: pose || talk, missing: Boolean(line.pose) };
}

// ---------------------------------------------------------------- times

/** How long a line takes, before its voice is there: about 2.4 words a second and a breath. */
export function secondsFor(line: Pick<ScriptLine, "text">): number {
  const words = line.text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return words ? Math.round(Math.max(1.2, words / 2.4 + 0.6) * 10) / 10 : 2;
}

/** `walk`: the pose it comes in or goes out with, and the frames that takes; none: it is just there, or gone. `speaks`: something is said. */
export type TimedLine = { character: string; pose: string; seconds: number; together: boolean; enters: boolean; leaves: boolean; speaks?: boolean; walk?: { pose: string; frames: number } };
/** A pose on a character's layer, in frames (`to`: the frame after its last). `still`: held on its first drawing, listening (`rest`: a walking pose, held
 *  where its feet are together). `line`: which line. `moves`: it walks in or out meanwhile, over this much (0..1) of the way. */
export type Block = { character: string; pose: string; from: number; to: number; still: boolean; line: number | null; rest?: boolean; moves?: { way: "in" | "out"; share: number } };
/** Every character's poses one after the other, when each line is said, and the scene's length, in frames. `posesOf`: a character's poses. */
export function timeline(lines: TimedLine[], posesOf: (character: string) => Pose[], fps: number): { blocks: Block[]; spans: { from: number; to: number }[]; length: number } {
  let now = 0, start = 0;
  const spans = lines.map((line) => {
    // (Who opens the scene by coming in and only then speaks needs the time for it; later in a scene it comes in while others still speak.)
    if (!line.together) start = now || (line.enters && line.speaks && line.walk && line.walk.pose !== line.pose ? line.walk.frames : 0);
    const to = start + Math.max(1, Math.round(line.seconds * fps));
    now = Math.max(now, to);
    return { from: start, to };
  });
  // Who goes after the last words is seen going.
  const gone = Math.max(now, ...lines.map((line, i) => (line.leaves && line.speaks && line.walk ? (line.walk.pose === line.pose ? spans[i].from : spans[i].to) + line.walk.frames : 0)));
  const length = gone + Math.round(fps / 2), cast = [...new Set(lines.map((line) => line.character))], blocks: Block[] = [];
  for (const character of cast) {
    const poses = posesOf(character), kindOf = (id: string) => poses.find((one) => one.id === id)?.kind, talk = talkPose(poses, cast.length > 1);
    const own = lines.map((line, i) => ({ line, i, ...spans[i] })).filter((one) => one.line.character === character);
    // Waiting for a line: sitting when it is said sitting, else as the character usually stands.
    const waiting = (id: string | undefined) => (id && kindOf(id) === "sitting" ? id : talk);
    /** How it stands after a line: a walking pose does not stay, unless it is not known as one (it may carry something): then with its feet together. */
    const after = (line: TimedLine) => (kindOf(line.pose) === "walking" ? { pose: talk, rest: false } : { pose: line.pose, rest: line.walk?.pose === line.pose });
    let at = 0;
    const put = (block: Omit<Block, "character" | "from">) => { if (block.to > at) { blocks.push({ character, from: at, ...block }); at = block.to; } };
    const hold = ({ pose, rest }: { pose: string; rest?: boolean }, to: number) => put({ pose, to, still: true, line: null, ...(rest ? { rest } : {}) });
    own.forEach((one, k) => {
      const { line, i } = one, before = own[k - 1]?.line, walk = line.walk, same = walk?.pose === line.pose;
      const from = Math.max(at, one.from), to = Math.max(from + 1, one.to), moves = (way: "in" | "out", frames: number) => ({ way, share: line.speaks && walk ? Math.min(1, frames / walk.frames) : 1 });
      if (from > at && !line.enters && !before?.leaves) hold(before ? after(before) : { pose: waiting(line.pose) }, from);
      if (line.enters && walk) {
        if (!line.speaks) { at = from; put({ pose: walk.pose, to, still: false, line: i, moves: moves("in", to - from) }); } else {
          // Speaking while it walks, it is there by the line's end; else before the line begins.
          const there = same ? Math.min(to, from + walk.frames) : from, begin = Math.max(at, there - walk.frames);
          if (there > begin) { at = begin; put({ pose: walk.pose, to: there, still: false, line: same ? i : null, moves: moves("in", there - begin) }); }
          at = there;
          const then = same ? after(line) : { pose: line.pose, rest: false };
          put({ pose: then.pose, to, still: then.rest, line: i, ...(then.rest ? { rest: true } : {}) });
        }
      } else if (line.leaves && walk && !line.speaks) { at = from; put({ pose: walk.pose, to, still: false, line: i, moves: moves("out", to - from) }); } else if (!(line.leaves && walk && same)) { at = from; put({ pose: line.pose, to, still: false, line: i }); } else {
        // Speaks first, and is out of the picture when it has spoken.
        at = from;
        put({ pose: after({ ...line, pose: kindOf(line.pose) === "walking" ? line.pose : talk }).pose, to: Math.max(from, to - walk.frames), still: false, line: i });
      }
      if (line.leaves && walk && line.speaks) {
        const end = Math.min(at + walk.frames, own[k + 1]?.from ?? Infinity);
        put({ pose: walk.pose, to: end, still: false, line: same ? i : null, moves: moves("out", end - at) });
      }
    });
    const last = own[own.length - 1].line;
    if (!last.leaves) hold(after(last), length);
  }
  return { blocks, spans, length };
}
