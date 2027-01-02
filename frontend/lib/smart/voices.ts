/**
 * Script to storyboard, the voices: which lines of the script a recording holds (the whole script, one scene, or a line or two), and where
 * each line is cut. Pure: no browser. The listening is lib/lipsync/auto.ts; the window is components/smart/StoryboardDialog.tsx.
 */
import { findLine, fits, turnsOf, type Heard, type Turn } from "../lipsync/speech";

/** A line in a recording, in frames from the file's start. `from`: where it is cut; `end`: its voice is over; `next`: the next line is cut (or the file ends). */
export type Cut = { from: number; end: number; next: number; fit: number };
export type VoiceLine = { who: string; text: string; scene: number };

/** A line counts as heard from here on; a few that were spoken in other words are let through. */
const HEARD = 0.5, ENOUGH = 0.8;
/** Seconds before a line's first sound, and after its last one where no other line follows. */
const LEAD = 0.1, TAIL = 0.35;
/** Quiet for this many frames is a pause, not the stop inside a word. */
const PAUSE = 4;

/** The lines spoken in a recording: the first of them, and when each is said. `taken`: lines that other recordings have already. */
export function matchLines(heard: Heard, lines: VoiceLine[], words: Map<string, string>, vocab: Record<string, number>, taken: Set<number> = new Set()): { from: number; turns: Array<Turn | null> } | null {
  const inTurn = (from: number, to: number) => {
    const said = turnsOf(heard, lines.slice(from, to), words, vocab);
    return said && said.turns.filter((turn) => !turn || turn.fit >= HEARD).length >= said.turns.length * ENOUGH ? { from, to, turns: said.turns, fit: fits(said.timed) } : null;
  };
  const whole = lines.length > 1 ? inTurn(0, lines.length) : null;
  if (whole) return whole;
  const free = (from: number, to: number) => lines.slice(from, to).every((_, i) => !taken.has(from + i));
  const scenes = [...new Set(lines.map((line) => line.scene))].map((scene) => { const from = lines.findIndex((line) => line.scene === scene); return inTurn(from, from + lines.filter((line) => line.scene === scene).length); }).filter((one) => one !== null)
    .sort((a, b) => Number(free(b.from, b.to)) - Number(free(a.from, a.to)) || b.fit - a.fit);
  const found = findLine(heard, lines, words, vocab, taken.size ? Math.max(...taken) + 1 : 0), scene = scenes[0];
  if (scene && (!found || scene.to - scene.from >= found.to - found.from)) return scene;
  const said = found && turnsOf(heard, lines.slice(found.from, found.to), words, vocab);
  return said ? { from: found.from, turns: said.turns } : null;
}

/** Where each line is cut: in the quiet just before its first sound. `loudness`: of every frame of the file. */
export function cutsOf(turns: Array<Turn | null>, loudness: ArrayLike<number>, fps: number): Array<Cut | null> {
  const count = loudness.length, quiet = (Array.from(loudness).sort((a, b) => a - b)[Math.floor(count * 0.95)] || 0) * 0.06, frame = (seconds: number) => Math.max(0, Math.min(count, Math.round(seconds * fps)));
  const spoken = turns.flatMap((turn, i) => (turn ? [{ i, turn }] : [])), cuts: Array<Cut | null> = turns.map(() => null);
  let over = 0;
  spoken.forEach(({ i, turn }, k) => {
    const first = Math.max(over, frame(turn.from)), following = spoken[k + 1];
    let from = first;
    while (from > over && loudness[from - 1] > quiet) from -= 1;
    const before = k ? cuts[spoken[k - 1].i]! : null;
    // The line before was heard as lasting right up to here (its last sound laid on this line's first): a real pause just before is the place.
    let pause = from;
    if (before && from === over) while (pause > before.from + PAUSE && from - pause < 0.3 * fps && loudness[pause - 1] > quiet) pause -= 1;
    if (before && from === over && Array.from({ length: PAUSE }, (_, n) => loudness[pause - 1 - n]).every((level) => level <= quiet)) {
      from = Math.max(before.from + 1, pause - Math.round(LEAD * fps));
      before.end = Math.min(before.end, from);
      while (before.end > before.from + 1 && loudness[before.end - 1] <= quiet) before.end -= 1;
    } else if (from === over && over > 0) { // No quiet between two lines: the softest place.
      for (let f = over; f <= first; f += 1) if (loudness[f] < loudness[from]) from = f;
    } else from = Math.max(over, from - Math.round(LEAD * fps));
    const limit = following ? Math.max(from + 1, frame(following.turn.from)) : count;
    let end = Math.min(limit, Math.max(from + 1, frame(turn.to)));
    while (end < limit && loudness[end] > quiet) end += 1;
    // (Sound right up to the next line: it is cut where this one's last sound was.)
    if (following && end === limit) end = Math.min(limit, Math.max(from + 1, frame(turn.to)));
    cuts[i] = { from, end, next: count, fit: turn.fit };
    if (k) cuts[spoken[k - 1].i]!.next = from;
    over = end;
  });
  return cuts;
}

/** How long a line with a voice takes, in frames: to the next line as it was recorded, or a breath after it when something else comes next. `follows`: the cut of the scene's next line (same recording). */
export const spanOf = (cut: Cut, follows: Cut | undefined, fps: number) => (follows?.from === cut.next ? cut.next : Math.min(cut.next, cut.end + Math.round(TAIL * fps))) - cut.from;
