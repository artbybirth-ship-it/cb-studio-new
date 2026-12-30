import type { CharacterKeyframe, EditorObject, RowPiece } from "@/types";
// The timeline's frame grid: the project's frame rate.
import { sceneFps as GRID_FPS } from "./frameRate";

/**
 * Timeline layers that hold several objects (Merge Layers, Animate style). Objects keep their own
 * entries in the scene (exports and both backends read them as before); a shared `layer` tag puts
 * them on one timeline row. An object without a tag is a layer of its own, keyed by its id.
 */
export const layerKeyOf = (object: EditorObject) => object.layer || object.id;

/**
 * Is a layer drawn at this time? The same frames the timeline shows as its span: from its start
 * frame up to the frame before start + length (the next frame is a blank frame, as in Animate).
 * public/render-harness.html repeats this rule for export.
 */
export function inLayerSpan(object: EditorObject, seconds: number): boolean {
  const start = Math.max(0, Number(object.startTime || 0));
  const frame = Math.floor(seconds * GRID_FPS + 1e-4);
  const startFrame = Math.round(start * GRID_FPS);
  if (frame < startFrame) return false;
  if (!object.actionDurationMs) return true;
  return frame < Math.max(startFrame + 1, Math.round((start + object.actionDurationMs / 1000) * GRID_FPS));
}

/** The objects on a layer, bottom to top (scene order). */
export const layerMembers = (objects: EditorObject[], key: string) => objects.filter((item) => layerKeyOf(item) === key);

/**
 * ⌘G groups on the timeline (like a symbol in Animate): a group's objects show as one row, keyed
 * "group:<id>", until the group is entered; then the timeline shows only the group's own layers.
 */
const GROUP_ROW = "group:";
export const isGroupRow = (key: string | null | undefined) => Boolean(key && key.startsWith(GROUP_ROW));
export const groupOfRow = (key: string) => key.slice(GROUP_ROW.length);
/** The timeline row an object is on: its group's row (unless that group is entered), else its layer. */
export const rowKeyOf = (object: EditorObject, enteredGroup?: string | null) =>
  (object.group && object.group !== enteredGroup ? `${GROUP_ROW}${object.group}` : layerKeyOf(object));
/** The objects on a row (a group row: every object of the group), bottom to top. */
export const rowMembersOf = (objects: EditorObject[], key: string) =>
  (isGroupRow(key) ? objects.filter((item) => item.group === groupOfRow(key)) : layerMembers(objects, key));

/**
 * Who may share a layer: anything except characters; a character's layer holds just that
 * character — except body-part layers (Distribute to Layers) of one character, which may share.
 */
/** Sound with anything else on one layer: an audio layer holds only sound (no drawing, object, character or body part). */
export function mixesSound(objects: EditorObject[]) {
  const things = objects.filter((item) => item.type !== "empty");
  return things.some((item) => item.type === "audio") && things.some((item) => item.type !== "audio");
}

export function canShareLayer(objects: EditorObject[]) {
  const things = objects.filter((item) => item.type !== "empty");
  if (mixesSound(things)) return false;
  // (A symbol of the scene has its layer to itself as a character has: it moves by its own keyframes.)
  const characters = things.filter((item) => item.type === "character" || item.assetKind === "symbol");
  if (!characters.length) return true;
  return characters.length === things.length && characters.every((item) => item.onlyParts?.length && item.assetUrl === characters[0].assetUrl);
}

/** An object's frames on the timeline: from its first up to (not with) `end`; Infinity: it runs on to the scene's end. */
const framesOf = (item: EditorObject) => {
  const start = Math.max(0, Number(item.startTime || 0)), from = Math.round(start * GRID_FPS);
  return { from, end: item.actionDurationMs ? Math.max(from + 1, Math.round((start + item.actionDurationMs / 1000) * GRID_FPS)) : Infinity };
};
/** Whether two objects have a frame of the timeline in common. */
export const framesOverlap = (a: EditorObject, b: EditorObject) => { const x = framesOf(a), y = framesOf(b); return x.from < y.end && y.from < x.end; };

/**
 * Whether `incoming` can go on a layer that holds `members` (each where its times say): a character, or a sound among sounds, may
 * follow another on one layer (Animate), never share its frames; an audio layer holds only sound; the rest shares as canShareLayer says.
 */
export function fitsLayer(members: EditorObject[], incoming: EditorObject[]) {
  if (mixesSound([...members, ...incoming])) return false;
  if (canShareLayer([...members, ...incoming])) return true;
  const solid = (list: EditorObject[]) => list.filter((item) => item.type !== "empty");
  return !solid(members).some((item) => solid(incoming).some((other) => framesOverlap(item, other)));
}

/** Takes objects off the scene (Delete, Cut). On a layer with other content their frames become a blank keyframe (Animate), so what follows stays in place. */
export function removeObjects(objects: EditorObject[], ids: ReadonlySet<string>): EditorObject[] {
  const left = objects.filter((item) => !ids.has(item.id));
  const filled = new Set(left.filter((item) => item.type !== "empty").map(layerKeyOf));
  return objects.flatMap((item) => {
    const key = layerKeyOf(item);
    // A layer left with only blank keyframes goes; so does a blank keyframe that was picked itself.
    if (!ids.has(item.id)) return item.type === "empty" && !filled.has(key) && objects.some((other) => ids.has(other.id) && other.type !== "empty" && layerKeyOf(other) === key) ? [] : [item];
    if (item.type === "empty" || !filled.has(key) || left.some((other) => layerKeyOf(other) === key && framesOverlap(item, other))) return [];
    return [{ id: `blank-${item.id}`, type: "empty" as const, name: "Empty layer", x: item.x, y: item.y, startTime: item.startTime, ...(item.actionDurationMs ? { actionDurationMs: item.actionDurationMs } : {}),
      layer: key, ...(item.layerName ? { layerName: item.layerName } : {}), ...(item.group ? { group: item.group, groupName: item.groupName, ...(item.groupMotion ? { groupMotion: item.groupMotion } : {}) } : {}) }];
  });
}

/** The objects of a layer in time order when they follow one another (no two on one frame); null when some are shown together. */
export function rowPiecesOf(members: EditorObject[]): RowPiece[] | null {
  if (members.length < 2) return null;
  const pieces = members.map((item) => { const { from, end } = framesOf(item); return { id: item.id, frame: from, frames: end - from, blank: item.type === "empty", source: item }; }).sort((a, b) => a.frame - b.frame);
  return pieces.every((piece, index) => !index || pieces[index - 1].frame + pieces[index - 1].frames <= piece.frame) ? pieces : null;
}

/** Between which frames (`from` up to, not with, `end`) a piece can be moved or stretched: up to its neighbours, a blank keyframe next to it keeping one frame. */
export function pieceRoom(pieces: RowPiece[], id: string): { from: number; end: number } {
  const at = pieces.findIndex((piece) => piece.id === id);
  let from = 0, end = Infinity;
  for (let i = at - 1, held = 0; i >= 0; i--) { if (!pieces[i].blank) { from = pieces[i].frame + pieces[i].frames + held; break; } held += 1; if (i === 0) from = held; }
  for (let i = at + 1, held = 0; i < pieces.length; i++) { if (!pieces[i].blank) { end = pieces[i].frame - held; break; } held += 1; }
  return { from, end };
}

/**
 * One timeline row per layer, bottom to top like the scene (the timeline lists them top first). A
 * layer of one object is that object itself; a layer of several, or a ⌘G group, is a combined row:
 * one frame span over all of them, and their keyframes. Rows are ordered by each one's top object.
 * Inside an entered group only the group's own layers are listed.
 */
/** The shape tweens of a layer's objects: each drawing marked shapeTween whose span runs into another drawing's keyframe. */
export function shapeTweenSpans(members: EditorObject[]): Array<{ from: number; to: number; id: string; ease: number }> {
  const frameOf = (item: EditorObject) => Math.round(Math.max(0, Number(item.startTime || 0)) * GRID_FPS);
  const out: Array<{ from: number; to: number; id: string; ease: number }> = [];
  for (const item of members) {
    if (!item.shapeTween || item.type !== "drawing" || !item.actionDurationMs) continue;
    const from = frameOf(item), end = Math.round((Math.max(0, Number(item.startTime || 0)) + Number(item.actionDurationMs) / 1000) * GRID_FPS);
    if (members.some((other) => other !== item && other.type === "drawing" && frameOf(other) === end) && end > from) out.push({ from, to: end - 1, id: item.id, ease: (item.shapeEase?.easeOut ?? 0) - (item.shapeEase?.easeIn ?? 0) });
  }
  return out;
}

export function timelineRows(allObjects: EditorObject[], enteredGroup?: string | null): EditorObject[] {
  const objects = enteredGroup ? allObjects.filter((item) => item.group === enteredGroup) : allObjects;
  const keyOf = (item: EditorObject) => rowKeyOf(item, enteredGroup);
  const topIndex = new Map<string, number>();
  objects.forEach((item, index) => topIndex.set(keyOf(item), index));
  const keys = Array.from(topIndex.keys()).sort((a, b) => topIndex.get(a)! - topIndex.get(b)!);
  return keys.map((key) => {
    const members = objects.filter((item) => keyOf(item) === key);
    if (members.length === 1 && members[0].id === key) return members[0];
    const top = members[members.length - 1];
    // What the row is named and drawn as: its content, not its blank keyframes (they hold nothing).
    const filled = members.filter((item) => item.type !== "empty");
    const lead = filled[filled.length - 1] ?? top;
    const groupName = isGroupRow(key) ? top.groupName || "Group" : null;
    const starts = members.map((item) => Math.max(0, Number(item.startTime || 0)));
    const start = Math.min(...starts);
    const openEnded = members.some((item) => !item.actionDurationMs);
    const end = Math.max(...members.map((item, index) => starts[index] + Number(item.actionDurationMs || 0) / 1000));
    const characters = members.filter((item) => item.type === "character");
    const pieces = isGroupRow(key) ? null : rowPiecesOf(members);
    const inOrder = pieces ? [...pieces].map((piece) => piece.source) : members;
    // Keyframe marks of every object (their tween arrows are left out: they belong to one object each).
    // A group's row shows the group's own motion (keyframes and tweens).
    const keyframes: CharacterKeyframe[] = isGroupRow(key)
      ? (top.groupMotion?.keyframes || []).map((frame) => ({ id: frame.id, time: frame.time, x: frame.x, y: frame.y, rotation: frame.rotation, scale: frame.scale, tween: frame.tween }))
      : inOrder.filter((item) => item.type === "character" || (item.keyframes || []).length).flatMap((item) => {
        const own = [...(item.keyframes || [])].sort((a, b) => a.time - b.time);
        // Objects that follow one another keep their tweens (none runs from one into the next).
        return own.map((frame, index) => ({ ...frame, tween: members.length > 1 && (!pieces || index === own.length - 1) ? false as const : frame.tween }));
      });
    const sameType = (filled.length ? filled : members).every((item) => item.type === lead.type);
    // Each object starts a keyframe of the layer (Animate: content keyframes ◆, blank keyframes ◇).
    const marks = Array.from(members.reduce((map, item) => {
      const frame = Math.round(Math.max(0, Number(item.startTime || 0)) * GRID_FPS);
      map.set(frame, (map.get(frame) ?? true) && item.type === "empty");
      return map;
    }, new Map<number, boolean>())).map(([frame, blank]) => ({ frame, blank }));
    // (A group's row marks them only when it has blank frames to show.)
    const rowKeys = isGroupRow(key) && !marks.some((mark) => mark.blank) ? undefined : marks;
    return {
      ...lead,
      id: key,
      type: sameType ? lead.type : characters.length ? "character" : "prop",
      rowKeys,
      rowPieces: pieces ?? undefined,
      rowShapeTweens: isGroupRow(key) ? undefined : shapeTweenSpans(members),
      // The row shows the group's name, the layer's own name (layerName, kept on every object), else its objects' names, top first.
      // (Characters, sounds or symbols one after another: the first one's name stays the layer's, whoever follows; Animate's layer keeps its name too.)
      name: groupName || top.layerName || (pieces && (characters.length || filled.some((item) => item.type === "audio" || item.assetKind === "symbol")) ? pieces.find((piece) => !piece.blank)?.source.name : "") || [...(filled.length ? filled : members)].reverse().map((item) => item.name).filter((name, index, all) => all.indexOf(name) === index).join(", "),
      layerName: groupName || top.layerName,
      startTime: start,
      actionDurationMs: openEnded ? undefined : (end - start) * 1000,
      keyframes,
      partKeyframes: {},
      animationClips: [],
      manualMotionRange: null,
      sourceAnimationClips: [],
      hidden: members.every((item) => item.hidden),
      locked: members.every((item) => item.locked),
      loopMode: characters.some((item) => item.loopMode === "loop") ? "loop" : lead.loopMode,
      assetKind: characters.length && characters.every((item) => item.assetKind === "animate-createjs") ? "animate-createjs" : lead.assetKind,
    };
  });
}

/**
 * Copies (paste, ⌥-drag) get layers and ⌘G groups (timeline groups and groups inside a layer) of their own: copies that shared a merged layer
 * or a group share a new one, never the originals'; a lone copy is a plain object again.
 */
export function retagCopies(copies: EditorObject[], stamp: number) {
  for (const field of ["layer", "group", "shapeGroup"] as const) {
    const counts = new Map<string, number>();
    copies.forEach((copy) => { const tag = copy[field]; if (tag) counts.set(tag, (counts.get(tag) || 0) + 1); });
    const fresh = new Map<string, string>();
    for (const copy of copies) {
      const tag = copy[field];
      if (!tag) continue;
      if ((counts.get(tag) || 0) < 2) {
        delete copy[field];
        if (field === "layer") delete copy.layerName;
        continue;
      }
      if (!fresh.has(tag)) fresh.set(tag, `${field}-${stamp.toString(36)}-${fresh.size}`);
      copy[field] = fresh.get(tag);
    }
  }
  return copies;
}

/** Rebuilds the stacking order from row keys (bottom to top), each row's objects kept together. The
 *  rows' objects take the places they held among themselves (inside a group: only the group's). */
export function orderByLayers(objects: EditorObject[], keysBottomUp: string[]): EditorObject[] {
  const ordered = keysBottomUp.flatMap((key) => rowMembersOf(objects, key));
  const moving = new Set(ordered);
  if (moving.size !== ordered.length) return objects;
  let next = 0;
  return objects.map((item) => (moving.has(item) ? ordered[next++] : item));
}
