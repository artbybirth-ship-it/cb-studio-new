/**
 * The markers on the timeline's ruler (Animate), for Edit multiple frames and Onion skin: which frames they hold, and the onion skins
 * drawn for the frames between them. Kept apart from the components so node tests can load it (tools/native-test/frame_marks.test.js).
 */

export type FrameSpan = { from: number; to: number };
export type OnionGhost = { frame: number; color: string; alpha: number };
/** "around": the markers (3 frames either side of the playhead until one is dragged); "all": the whole timeline; "selected": the frames
 *  selected on the timeline (Edit multiple frames' default: switched on, the 7 frames round the playhead are selected; none selected,
 *  the markers round the playhead). */
type Frames = "all" | "selected" | "around";
type Head = { multi: boolean; onion: boolean; multiFrames: Frames; onionFrames: Frames; multiMarks: FrameSpan | null; onionMarks: FrameSpan | null };

/** The frames either side of the playhead that the markers hold by default (7 frames in all), Edit multiple frames and Onion skin alike. */
export const MARKS_AROUND = 3;
/**
 * The frames a switch works on at `playhead` (frame numbers from 0): All Frames, every frame up to `last` (the timeline's last frame);
 * "Selected frames", the frames selected on the timeline (`selection`); else (or none selected) the markers as last dragged, or 3 frames
 * either side of the playhead. Null when the switch is off.
 */
export function headSpan(head: Head, kind: "multi" | "onion", playhead: number, last = Infinity, selection: FrameSpan | null = null): FrameSpan | null {
  if (!(kind === "multi" ? head.multi : head.onion)) return null;
  const frames = kind === "multi" ? head.multiFrames : head.onionFrames, marks = kind === "multi" ? head.multiMarks : head.onionMarks;
  if (frames === "all") return { from: 0, to: Math.max(0, last) };
  if (frames === "selected" && selection) return { from: Math.max(0, Math.min(selection.from, selection.to)), to: Math.max(selection.from, selection.to) };
  if (marks) return marks;
  const at = Math.max(0, Math.round(playhead));
  return { from: Math.max(0, at - MARKS_AROUND), to: at + MARKS_AROUND };
}

/**
 * Loop playback (Animate): the frames that play round. More than one frame selected on the timeline (`selection`): those; else the loop
 * markers as last dragged (`marks`); else the whole timeline, up to `last`.
 */
export function loopSpan(marks: FrameSpan | null | undefined, selection: FrameSpan | null | undefined, last: number): FrameSpan {
  const picked = selection && selection.to !== selection.from ? { from: Math.min(selection.from, selection.to), to: Math.max(selection.from, selection.to) } : marks;
  const end = Math.max(0, last);
  if (!picked || picked.from > end) return { from: 0, to: end };
  return { from: Math.max(0, picked.from), to: Math.min(end, picked.to) };
}
/** The frame `step` frames after `frame` in a loop over `span`; from outside it, the loop's first frame. */
export function loopNext(frame: number, step: number, span: FrameSpan): number {
  if (frame < span.from || frame > span.to) return span.from;
  return span.from + ((frame - span.from + step) % (span.to - span.from + 1));
}

/** Onion skin shows at most this many frames on each side of the playhead (the nearest), so a long span stays quick to draw. */
export const ONION_SIDE_MAX = 12;
/**
 * The skins between the markers (Animate's onion skin): every frame in [span.from, span.to] but the playhead's, frames before it in
 * the Prev colours and frames after it in the next colours (`colors`: Prev 02, Prev 01, Center, next 01, next 02; with a Keyframe
 * Range of 5 the farther half of each side takes Prev 02 / next 02), the nearest at `opacity` % and the farthest fainter. Farthest
 * first, so the nearest skins lie on top. The scene's skins and a pose's own (NativePoseEditor) alike.
 */
export function ghostsBetween(current: number, span: { from: number; to: number }, options: { range: number; colors: string[]; opacity: number }): OnionGhost[] {
  if (options.opacity <= 0) return [];
  const strength = options.opacity / 100;
  const before: number[] = [], after: number[] = [];
  for (let frame = Math.min(span.to, current - 1); frame >= Math.max(0, span.from) && before.length < ONION_SIDE_MAX; frame -= 1) before.push(frame);
  for (let frame = Math.max(span.from, current + 1, 0); frame <= span.to && after.length < ONION_SIDE_MAX; frame += 1) after.push(frame);
  const ghosts: Array<OnionGhost & { far: number }> = [];
  const side = (frames: number[], near: string, far: string) => frames.forEach((frame, k) => {
    const farther = options.range >= 5 && frames.length > 1 && k >= Math.ceil(frames.length / 2);
    const fade = frames.length > 1 ? k / (frames.length - 1) : 0;
    ghosts.push({ frame, color: farther ? far : near, alpha: strength * (1 - 0.65 * fade), far: Math.abs(frame - current) });
  });
  side(before, options.colors[1], options.colors[0]);
  side(after, options.colors[3], options.colors[4]);
  return ghosts.sort((a, b) => b.far - a.far).map(({ frame, color, alpha }) => ({ frame, color, alpha }));
}
