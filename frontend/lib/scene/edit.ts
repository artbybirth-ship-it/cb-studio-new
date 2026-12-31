/**
 * Stage C3c: the scene timeline's frame actions as Animate does them, on a whole layer (lib/scene/document.ts SceneLayer), not on
 * each object of it separately.
 *
 * A layer is a row of frame spans (Animate's keyframes, each held until the next); a span holds its elements. Frames are whole grid
 * frames, `from`..`to` inclusive (the timeline's selection).
 * - insertFrames (F5): the keyframe at `from` grows; every later keyframe moves right. Past the layer's end, the last keyframe is
 *   held up to `to`.
 * - removeFrames (Shift+F5): the frames go; later keyframes move left; a keyframe left with no frames goes with its content.
 * - keyframe (F6): a new keyframe at `from` with a copy of what is shown there (content edited on it no longer changes the one before).
 *   Past the end, the last keyframe is held up to it first.
 * - blankKeyframe (F7): from `from` on, the keyframe's frames are a blank keyframe (to be drawn into), until its old end. On a frame that
 *   already starts a keyframe it does nothing (its content is never thrown away silently).
 * - clearKeyframe (Shift+F6): the keyframes starting in `from`..`to` become frames of the keyframe before them (their content goes).
 *
 * Characters' motion keys (element.keys) move with their frames. Stage C4a: on a character's frames its motion keys are its keyframes
 * (Animate's property keyframes, the position tweening between them as the key says), and the same actions follow Animate's rules:
 * - F6 adds a motion key (where it is drawn there); on a keyframe it does nothing.
 * - F7 shows nothing from the frame up to the next keyframe; the character carries on from that keyframe (a copy of it, its own body
 *   animation going on where it was, not starting over).
 * - Shift+F6 takes motion keys away; a keyframe that starts a run of frames goes into the one before it, as for any layer. The pieces
 *   of one character that meet again (F7 then Shift+F6 on the blank keyframe) become one character again, its tween going on.
 *
 * Every action works on a document from toScene and hands back a message when it cannot be done; fromScene writes the result back.
 */
import type { EditorObject } from "@/types";
import { keysOf, matrixOf, SCENE_FPS, type SceneDocument, type SceneElement, type SceneLayer, type SceneSpan } from "./document";
import { keysOpacity, opacityAtTime, resolveCharacterTransformAtTime, sortKeyframes, upsertCharacterKeyframe, withKeyedLook } from "../keyframes";

export type FrameEdit = { done: true } | { done: false; why: string };
const ok: FrameEdit = { done: true };
const no = (why: string): FrameEdit => ({ done: false, why });

/** Ids for copies (unique in the scene): the caller's maker, told which element is copied (none for a blank keyframe). */
export type IdMaker = (copied?: SceneElement) => string;

const end = (span: SceneSpan) => span.i + span.d; // first frame after it
const sorted = (layer: SceneLayer) => layer.spans.sort((a, b) => a.i - b.i);
/** The keyframe shown at frame `f` (the last one starting at or before it that still holds it). */
export function spanAt(layer: SceneLayer, f: number): SceneSpan | undefined {
  return [...sorted(layer)].reverse().find((span) => span.i <= f && f < end(span));
}
const shiftKeys = (span: SceneSpan, after: number, by: number) => {
  for (const element of span.elements) if (element.keys.length) element.keys = element.keys.map((key) => (key.f > after ? { ...key, f: Math.max(0, key.f + by) } : key));
};
/** Characters, and scene symbols (lib/sceneSymbols): they have a timeline of their own that plays on, and move by motion keys. */
const playsOn = (element: SceneElement) => element.k === "character" || element.k === "symbol";
const holdsCharacter = (span: SceneSpan | undefined) => Boolean(span?.elements.some(playsOn));
/** An element that moves by motion keys: a character, or a picture / drawing / text joined by a classic tween (its keys are its keyframes). */
const movesByKeys = (element: SceneElement) => playsOn(element) || element.keys.length > 0;
const holdsMover = (span: SceneSpan | undefined) => Boolean(span?.elements.some(movesByKeys));
/** Whether a layer's keyframe actions are this module's (no character on it) or the editor's motion keys. */
export const isContentLayer = (layer: SceneLayer) => !layer.spans.some(holdsCharacter);

/** A copy of an element for a new keyframe: its own id, the same look; it goes on top of its layer (no stacking place yet). */
function copyOf(element: SceneElement, id: string): SceneElement {
  const source = JSON.parse(JSON.stringify(element.source)) as EditorObject;
  source.id = id;
  return { ...element, id, source, keys: element.keys.map((key) => ({ ...key })), z: undefined };
}
// ---------------------------------------------------------------- characters (C4a)

const isCharacter = playsOn;
/** An element given a new saved object: what the timeline holds of it follows (fromScene then writes nothing over it). */
function withSource(element: SceneElement, source: EditorObject): SceneElement {
  return { ...element, id: source.id, name: source.name, source, m: matrixOf(source), keys: keysOf(source), alpha: Number(source.opacity ?? 1),
    pivot: [Number(source.pivotX ?? 0.5), Number(source.pivotY ?? 0.5)] };
}
const sourceOf = (element: SceneElement): EditorObject => JSON.parse(JSON.stringify(element.source));
/** Whether frame `f` of a span is a keyframe: its first frame, or a motion key of a character in it. */
const isKeyAt = (span: SceneSpan, f: number) => f === span.i || span.elements.some((element) => movesByKeys(element) && element.keys.some((key) => key.f === f));
/** A character's own clock moved on by `ms`: the body animation shown at `ms` into it is where the copy starts. */
function clockOn(source: EditorObject, ms: number) {
  if (source.sourceAnimationClips?.length) {
    const by = ms / 1000;
    source.sourceAnimationClips = source.sourceAnimationClips.map((clip) => ({ ...clip, start: clip.start - by })).filter((clip) => clip.start + clip.duration > 0);
  } else if (ms) source.sourceOffsetMs = Math.max(0, Number(source.sourceOffsetMs || 0)) + ms;
}
/** A motion key at frame `f` where the character is drawn there (the editor's K / F6: a tween it splits goes on on both sides). */
function addMotionKey(element: SceneElement, f: number): SceneElement {
  const source = sourceOf(element);
  const time = f / SCENE_FPS, start = Math.max(0, Number(source.startTime || 0));
  let keyframes = sortKeyframes(source.keyframes || []);
  // The first key also fixes the first frame, so the frames before it keep where they were.
  if (!keyframes.length && Math.round(time * SCENE_FPS) !== Math.round(start * SCENE_FPS)) keyframes = upsertCharacterKeyframe({ ...source, keyframes }, start, resolveCharacterTransformAtTime(source, start), "manual", false);
  const previous = [...keyframes].reverse().find((key) => key.time < time - 1e-6);
  const next = keyframes.find((key) => key.time > time + 1e-6);
  const tween = previous && next && previous.tween !== false ? (previous.tween ? { ...previous.tween } : { easeIn: 0, easeOut: 0 }) : false;
  source.keyframes = upsertCharacterKeyframe({ ...source, keyframes }, time, resolveCharacterTransformAtTime(source, time), "manual", tween);
  // A symbol's keyframes hold its size and turn too (Animate): a zoom set on one stays there.
  if (element.k === "symbol") source.keyframes = withKeyedLook(source);
  return withSource(element, source);
}
/** The part of a character before frame `f`: its motion keys before it. */
function characterBefore(element: SceneElement, f: number): SceneElement {
  if (!element.keys.some((key) => key.f >= f)) return element;
  const source = sourceOf(element);
  source.keyframes = (source.keyframes || []).filter((key) => Math.round(Number(key.time || 0) * SCENE_FPS) < f);
  if (source.keyframes.length < 2 && source.manualMotionRange) source.manualMotionRange = null;
  return withSource(element, source);
}
/** The same character from frame `f` on, as its own copy: placed where it is drawn there, its motion keys from there on, its body
 *  animation going on from where it was. */
function characterFrom(element: SceneElement, f: number, id: string): SceneElement {
  const source = sourceOf(element);
  const start = Math.round(Math.max(0, Number(source.startTime || 0)) * SCENE_FPS);
  const at = resolveCharacterTransformAtTime(source, f / SCENE_FPS);
  source.id = id;
  source.x = at.x; source.y = at.y;
  // Keys with their own size / turn / stretch: the copy shows them as they were there.
  if ((source.keyframes || []).some((key) => key.look)) { source.scale = at.scale; source.rotation = at.rotation; source.stretchX = at.stretchX; source.stretchY = at.stretchY; }
  source.keyframes = (source.keyframes || []).filter((key) => Math.round(Number(key.time || 0) * SCENE_FPS) >= f);
  if (source.keyframes.length < 2 && source.manualMotionRange) source.manualMotionRange = null;
  // (No keyframe left of its own: the copy stands as see-through as it was there.)
  if (!source.keyframes.length && keysOpacity(element.source)) source.opacity = opacityAtTime(element.source, f / SCENE_FPS);
  clockOn(source, ((f - start) / SCENE_FPS) * 1000);
  source.startTime = f / SCENE_FPS;
  return { ...withSource(element, source), z: undefined };
}

/** What makes two pieces of a character the same character (everything but where and when they are). */
const LOOK_ONLY = new Set(["id", "layer", "x", "y", "startTime", "actionDurationMs", "keyframes", "sourceOffsetMs", "sourceAnimationClips", "manualMotionRange", "rowKeys"]);
const lookOf = (o: EditorObject) => JSON.stringify(Object.keys(o).filter((key) => !LOOK_ONLY.has(key)).sort().map((key) => [key, (o as Record<string, unknown>)[key]]));
/** Whether `b` (starting where `a` ends) carries on `a`: the same character, its body animation going on. */
function carriesOn(a: SceneElement, b: SceneElement, at: number): boolean {
  if (!isCharacter(a) || !isCharacter(b) || lookOf(a.source) !== lookOf(b.source)) return false;
  const shifted = sourceOf(a);
  clockOn(shifted, ((at - Math.round(Math.max(0, Number(a.source.startTime || 0)) * SCENE_FPS)) / SCENE_FPS) * 1000);
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  if (!same(shifted.sourceAnimationClips?.length ? shifted.sourceAnimationClips : null, b.source.sourceAnimationClips?.length ? b.source.sourceAnimationClips : null)) return false;
  if (Math.abs(Number(shifted.sourceOffsetMs || 0) - Number(b.source.sourceOffsetMs || 0)) > 1) return false;
  // Without motion keys on either, they must stand in the same place.
  if (!a.keys.length && !b.keys.length) return Number(a.source.x) === Number(b.source.x) && Number(a.source.y) === Number(b.source.y);
  return true;
}
/** One character made of two pieces that meet (`b` right after `a`): `a` runs on, with both pieces' motion keys. */
function joined(a: SceneElement, b: SceneElement, at: number): SceneElement {
  const source = sourceOf(a);
  const keys = sortKeyframes(source.keyframes || []);
  const start = Math.max(0, Number(source.startTime || 0));
  // A piece without keys holds where it stands: a key at its first frame keeps it there.
  const own = keys.length ? keys : [{ id: `kf-${a.id}-start`, time: start, x: Number(source.x || 0), y: Number(source.y || 0), scale: Number(source.scale || 1), rotation: Number(source.rotation || 0), generatedBy: "manual" as const, tween: false as const }];
  const later = sortKeyframes(b.source.keyframes || []);
  const theirs = later.length ? later : [{ id: `kf-${b.id}-start`, time: at / SCENE_FPS, x: Number(b.source.x || 0), y: Number(b.source.y || 0), scale: Number(b.source.scale || 1), rotation: Number(b.source.rotation || 0), generatedBy: "manual" as const, tween: false as const }];
  // A see-through keyed on either piece: every key says its own.
  if (keysOpacity(a.source) || keysOpacity(b.source) || Number(a.source.opacity ?? 1) !== Number(b.source.opacity ?? 1)) {
    for (const [list, piece] of [[own, a.source], [theirs, b.source]] as const) list.forEach((key, index) => { list[index] = { ...key, opacity: Number(key.opacity ?? piece.opacity ?? 1) }; });
  }
  source.keyframes = sortKeyframes([...own, ...theirs.filter((key) => !own.some((mine) => Math.round(mine.time * SCENE_FPS) === Math.round(key.time * SCENE_FPS)))]);
  return withSource(a, source);
}
/** Pieces of one character that meet on a layer become one again (a span right after another, each holding just that character). */
function joinPieces(layer: SceneLayer) {
  const spans = sorted(layer);
  for (let index = 0; index + 1 < spans.length; index += 1) {
    const a = spans[index], b = spans[index + 1];
    if (end(a) !== b.i || a.elements.length !== 1 || b.elements.length !== 1 || !carriesOn(a.elements[0], b.elements[0], b.i)) continue;
    a.elements = [joined(a.elements[0], b.elements[0], b.i)];
    a.d += b.d;
    a.open = b.open;
    layer.spans.splice(layer.spans.indexOf(b), 1);
    spans.splice(index + 1, 1);
    index -= 1;
  }
}

/** A blank keyframe's place holder: an empty element (drawing tools put new drawings into it). */
function blankElement(id: string, near?: SceneElement): SceneElement {
  const source: EditorObject = { id, type: "empty", name: "Blank keyframe", x: Number(near?.source.x ?? 0), y: Number(near?.source.y ?? 0) };
  // A blank keyframe of a ⌘G group's layer is the group's too: the group stays one row.
  const { group, groupName, groupMotion } = near?.source ?? {};
  if (group) Object.assign(source, { group, groupName, ...(groupMotion ? { groupMotion } : {}) });
  return { id, k: "empty", name: source.name, m: [1, 0, 0, 1, source.x, source.y], pivot: [0.5, 0.5], alpha: 1, keys: [], source };
}

/** What a new keyframe at `from` holds of an element shown before it: a blank stays blank, a character carries on, the rest is copied. */
const copyAt = (element: SceneElement, from: number, newId: IdMaker) =>
  element.k === "empty" ? blankElement(newId(), element) : isCharacter(element) ? characterFrom(element, from, newId(element)) : copyOf(element, newId(element));

/** F5: `count` frames at `from` on the layer. */
export function insertFrames(layer: SceneLayer, from: number, count: number): FrameEdit {
  if (count < 1) return no("Nothing to insert.");
  const spans = sorted(layer);
  if (!spans.length) return no("This layer has no frames.");
  const at = spanAt(layer, from);
  if (at) {
    if (!at.open) at.d += count;
    shiftKeys(at, from, count);
    for (const span of spans) if (span !== at && span.i > from) { span.i += count; shiftKeys(span, -1, count); }
    return ok;
  }
  const before = spans.filter((span) => end(span) <= from).pop();
  const later = spans.filter((span) => span.i > from);
  if (!later.length && before) {
    // Past the end: the last keyframe is held up to the selection's last frame (Animate).
    before.d = from + count - before.i;
    return ok;
  }
  // In the empty frames before or between keyframes: everything after moves right.
  for (const span of later) { span.i += count; shiftKeys(span, -1, count); }
  return ok;
}

/** Shift+F5: frames `from`..`to` go from the layer. */
export function removeFrames(layer: SceneLayer, from: number, to: number): FrameEdit {
  const spans = sorted(layer);
  const removedIn = (a: number, b: number) => Math.max(0, Math.min(b, to + 1) - Math.max(a, from));
  const total = spans.reduce((sum, span) => sum + span.d, 0);
  const gone = spans.reduce((sum, span) => sum + removedIn(span.i, end(span)), 0);
  if (!gone) return no("Those frames are already empty.");
  if (gone >= total) return no("A layer needs at least one frame — remove the layer instead.");
  const width = to - from + 1;
  layer.spans = spans.flatMap((span) => {
    const cut = removedIn(span.i, end(span));
    const startCut = removedIn(0, span.i); // frames removed before it
    // Motion keys in the removed frames go; later ones move left.
    for (const element of span.elements) if (element.keys.length) element.keys = element.keys.filter((key) => key.f < from || key.f > to).map((key) => (key.f > to ? { ...key, f: key.f - width } : key));
    const next = { ...span, i: span.i - startCut, d: span.d - cut };
    return next.d > 0 || (span.open && end(span) > to + 1) ? [next] : [];
  });
  return ok;
}

/**
 * F5 / ⇧F5 with no frames selected (Animate): `count` frames are put in, or taken out, at `from` on every layer, locked and hidden ones
 * too, so everything stays in time. A layer that ended before `from` is left as it is.
 */
export function wholeFrames(scene: SceneDocument, from: number, count: number, remove: boolean): boolean {
  const spans = scene.layers.flatMap((layer) => layer.spans);
  const last = spans.reduce((most, span) => Math.max(most, end(span)), 0);
  if (count < 1 || !last || (remove && from >= last)) return false;
  // Never the whole timeline: one frame stays.
  const take = remove ? Math.min(count, last - from, last - 1) : count;
  if (take < 1) return false;
  // What runs "to the end of the scene" gets an end of its own, so it grows and shrinks with the rest.
  for (const span of spans) span.open = false;
  let changed = false;
  for (const layer of scene.layers) {
    if (!layer.spans.some((span) => end(span) > from)) {
      // Past every layer's end: the ones that reach furthest are held on (Animate).
      if (!remove && from >= last) for (const span of layer.spans) if (end(span) === last) { span.d = from + take - span.i; changed = true; }
      continue;
    }
    if (!remove) { if (insertFrames(layer, from, take).done) changed = true; continue; }
    if (removeFrames(layer, from, from + take - 1).done) { changed = true; continue; }
    // Nothing of this layer in those frames: what comes after them still moves up.
    for (const span of layer.spans) if (span.i >= from + take) { span.i -= take; shiftKeys(span, -1, -take); changed = true; }
  }
  return changed;
}

/** The times a placed object keeps outside its frames (lip sync, moods, pitch, its group's motion) moved along with wholeFrames. */
export function shiftTimes(objects: EditorObject[], from: number, count: number, remove: boolean): EditorObject[] {
  const width = count / SCENE_FPS, at = from / SCENE_FPS;
  const moved = (seconds: number) => (seconds < at - 1e-6 ? seconds : !remove ? seconds + width : Math.max(at, seconds - width));
  const list = <T extends [number, ...unknown[]]>(keys: T[]): T[] => {
    const out: T[] = [];
    for (const key of keys) {
      const next = [Math.round(moved(key[0] / 1000) * 1000), ...key.slice(1)] as T;
      // Frames taken out: of the marks that fall together, the last one is what shows from there on.
      if (out.length && out[out.length - 1][0] >= next[0]) out[out.length - 1] = next; else out.push(next);
    }
    return out;
  };
  return objects.map((object) => {
    const lip = object.lipSync, motion = object.groupMotion;
    if (!lip && !motion?.keyframes?.length) return object;
    return {
      ...object,
      ...(lip ? { lipSync: { ...lip, keys: list(lip.keys), ...(lip.pitch ? { pitch: list(lip.pitch) } : {}), ...(lip.moods ? { moods: { ...lip.moods, keys: list(lip.moods.keys) } } : {}) } } : {}),
      ...(motion?.keyframes?.length ? { groupMotion: { ...motion, keyframes: motion.keyframes.map((key) => ({ ...key, time: moved(key.time) })) } } : {}),
    };
  });
}

/** F6 on a layer without characters: a new keyframe at `from`, holding a copy of what is shown there. */
export function keyframe(layer: SceneLayer, from: number, newId: IdMaker): FrameEdit {
  const spans = sorted(layer);
  const at = spanAt(layer, from);
  if (at && isKeyAt(at, from)) return no("There is already a keyframe on this frame.");
  if (at && holdsMover(at)) {
    // A character's keyframe is a motion key (where it is drawn there); what else the span holds stays as it is.
    at.elements = at.elements.map((element) => (movesByKeys(element) ? addMotionKey(element, from) : element));
    return ok;
  }
  const last = spans.filter((span) => end(span) <= from).pop();
  // (Not on a blank keyframe's frames: what F7 ended stays ended, and the new keyframe there is a blank one too.)
  if (!at && last && holdsMover(last) && !spans.some((span) => span.i > from)) {
    // Past the end: the character is held up to the new keyframe, a motion key there.
    last.d = from + 1 - last.i;
    last.open = false;
    last.elements = last.elements.map((element) => (movesByKeys(element) ? addMotionKey(element, from) : element));
    return ok;
  }
  if (at) {
    const tail: SceneSpan = { i: from, d: end(at) - from, open: at.open, elements: at.elements.map((element) => copyAt(element, from, newId)) };
    at.d = from - at.i;
    at.open = false;
    layer.spans.push(tail);
    return ok;
  }
  const before = spans.filter((span) => end(span) <= from).pop();
  const after = spans.find((span) => span.i > from);
  if (before && !after) {
    // Past the end: the last keyframe is held up to it, and the new keyframe (one frame) copies it.
    before.d = from - before.i;
    before.open = false; // (Left open it would run on under the new keyframe, and a click would pick both.)
    layer.spans.push({ i: from, d: 1, open: false, elements: before.elements.map((element) => copyAt(element, from, newId)) });
    return ok;
  }
  if (after) {
    // Before the first keyframe (or in a gap): that keyframe starts here instead.
    const target = before ?? after;
    if (target === after) { after.d += after.i - from; after.i = from; } else { target.d = from - target.i; target.open = false; layer.spans.push({ i: from, d: after.i - from, open: false, elements: target.elements.map((element) => copyAt(element, from, newId)) }); }
    joinPieces(layer);
    return ok;
  }
  return no("This layer has no frames.");
}

/** F7: a blank keyframe from `from` to the end of the keyframe there. Past the layer's end (Animate): the last keyframe is held up to
 *  it (a sound just ends where it ends) and the blank keyframe is one frame long; in a gap it runs to the next keyframe. */
export function blankKeyframe(layer: SceneLayer, from: number, newId: IdMaker): FrameEdit {
  const at = spanAt(layer, from);
  if (!at) {
    const spans = sorted(layer), last = spans.filter((span) => end(span) <= from).pop(), next = spans.find((span) => span.i > from);
    if (!last) return no("These frames are already empty.");
    if (last.elements.every((element) => element.k === "empty")) return no("These frames are already empty.");
    if (!next && !last.elements.some((element) => element.k === "audio")) { last.d = from - last.i; last.open = false; }
    layer.spans.push({ i: from, d: next ? next.i - from : 1, open: false, elements: [blankElement(newId(), last.elements[0])] });
    return ok;
  }
  if (at.elements.every((element) => element.k === "empty")) return no("These frames are already empty.");
  if (at.i === from) return no(at.i === sorted(layer)[0]?.i ? "A blank keyframe here would empty the whole layer — remove the layer instead." : "There is already a keyframe on this frame — pick a frame after it.");
  if (isKeyAt(at, from)) return no("There is already a keyframe on this frame — pick a frame after it.");
  if (holdsCharacter(at)) {
    // Blank up to the next keyframe (a motion key after it); the character carries on from there.
    const next = Math.min(...at.elements.flatMap((element) => (isCharacter(element) ? element.keys.map((key) => key.f) : [])).filter((f) => f > from && f < end(at)));
    const blankId = newId();
    if (Number.isFinite(next)) {
      layer.spans.push({ i: next, d: end(at) - next, open: at.open, elements: at.elements.map((element) => copyAt(element, next, newId)) });
      layer.spans.push({ i: from, d: next - from, open: false, elements: [blankElement(blankId, at.elements[0])] });
    } else layer.spans.push({ i: from, d: end(at) - from, open: at.open, elements: [blankElement(blankId, at.elements[0])] });
    at.elements = at.elements.map((element) => (isCharacter(element) ? characterBefore(element, from) : element));
    at.d = from - at.i;
    at.open = false;
    return ok;
  }
  layer.spans.push({ i: from, d: end(at) - from, open: at.open, elements: [blankElement(newId(), at.elements[0])] });
  at.d = from - at.i;
  at.open = false;
  return ok;
}

/**
 * Delete on selected frames (Animate): every keyframe shown in `from`..`to` loses its content and stays, blank, on its own frames; the
 * keyframes around it stay as they are (nothing is carried forward). A character's motion keys are keyframes of their own too.
 */
export function emptyKeyframes(layer: SceneLayer, from: number, to: number, newId: IdMaker): FrameEdit {
  let done = 0;
  for (const span of [...sorted(layer)]) {
    if (end(span) <= from || span.i > to || span.elements.every((element) => element.k === "empty")) continue;
    if (span.elements.some((element) => element.source.locked || element.k === "audio")) continue;
    // Where its keyframes begin: its first frame, and the motion keys inside it. Blank: from the one `from` is in to the end of `to`'s.
    const cuts = [span.i, ...new Set(span.elements.flatMap((element) => (movesByKeys(element) ? element.keys.map((key) => key.f) : [])).filter((f) => f > span.i && f < end(span)))].sort((a, b) => a - b);
    const lo = Math.max(span.i, ...cuts.filter((f) => f <= from));
    const hi = Math.min(end(span), ...cuts.filter((f) => f > to));
    const elements = span.elements, open = span.open, last = end(span);
    const blank = blankElement(newId(), elements[0]);
    if (hi < last) layer.spans.push({ i: hi, d: last - hi, open, elements: elements.map((element) => copyAt(element, hi, newId)) });
    if (lo > span.i) {
      span.elements = elements.map((element) => (isCharacter(element) ? characterBefore(element, lo) : element));
      span.d = lo - span.i;
      span.open = false;
      layer.spans.push({ i: lo, d: hi - lo, open: open && hi === last, elements: [blank] });
    } else {
      span.elements = [blank];
      span.d = hi - lo;
      span.open = open && hi === last;
    }
    done += 1;
  }
  return done ? ok : no("There is nothing to delete on these frames.");
}

/** Shift+F6 on a layer without characters: keyframes starting in `from`..`to` become frames of the one before them. */
export function clearKeyframe(layer: SceneLayer, from: number, to: number): FrameEdit {
  const spans = sorted(layer);
  // A character's motion keys in the frames (not the one its run of frames starts with: that is the span's own keyframe).
  let removed = 0;
  for (const span of spans) span.elements = span.elements.map((element) => {
    if (!isCharacter(element) || !element.keys.some((key) => key.f >= from && key.f <= to && key.f > span.i)) return element;
    const source = sourceOf(element);
    source.keyframes = (source.keyframes || []).filter((key) => { const f = Math.round(Number(key.time || 0) * SCENE_FPS); return f < from || f > to || f <= span.i; });
    if (source.keyframes.length < 2 && source.manualMotionRange) source.manualMotionRange = null;
    removed += 1;
    return withSource(element, source);
  });
  const cleared = spans.filter((span) => span.i >= from && span.i <= to);
  if (!cleared.length) return removed ? ok : no("There is no keyframe on the selected frame.");
  for (const span of cleared) {
    const index = layer.spans.indexOf(span);
    const before = index > 0 ? layer.spans[index - 1] : undefined;
    if (!before) continue; // the layer's first keyframe stays (nothing before it to hold)
    before.d = end(span) - before.i;
    before.open = span.open;
    layer.spans.splice(index, 1);
    removed += 1;
  }
  joinPieces(layer);
  return removed ? ok : no("The first keyframe of a layer can't be cleared — there is nothing before it to continue.");
}

/** The layer of a document by its key (lib/layerRows layerKeyOf). */
export const layerOf = (doc: SceneDocument, key: string) => doc.layers.find((layer) => layer.key === key);
