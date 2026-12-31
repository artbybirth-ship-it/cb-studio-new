/**
 * Scene symbols: Convert to Symbol (F8) on anything on the stage (characters, drawings, text, pictures, backgrounds, groups, other
 * symbols), as Animate makes a graphic symbol of whole layers.
 *
 * The symbol keeps those objects as they were (LibrarySymbol.objects: the stage's own places, times counted from the symbol's first
 * frame) with a timeline of its own (`duration`). An instance on the stage is one object (type "prop", assetKind "symbol", sceneSymbol:
 * the symbol's id): it moves, sizes, turns, gets keyframes and tweens and sits on a layer like a character. The scene engine draws the
 * symbol's objects in its place (lib/scene/render drawSymbol). Drawings alone keep the older kind of symbol (lib/symbols).
 */
import type { CharacterKeyframe, EditorData, EditorObject, LibrarySymbol, ProjectLibrary } from "@/types";
import { sceneFps } from "./frameRate";
import { resolveGroupPose, sortGroupKeyframes } from "./groupMotion";
import { framesOverlap, layerKeyOf } from "./layerRows";
import { keyLook, keysOpacity, objectLook, resolveCharacterTransformAtTime, sortKeyframes, type CharacterTransform } from "./keyframes";
import { shiftObjectTimes } from "./layerSplit";
import type { SceneSound } from "./audio/sound";
import type { MoodKey, MouthKey } from "./lipsync/mouth";

export const isSceneSymbol = (def: LibrarySymbol | null | undefined): def is LibrarySymbol & { objects: EditorObject[] } => Array.isArray(def?.objects);
/** An instance of a scene symbol on the stage. */
export const isSymbolObject = (o: Pick<EditorObject, "assetKind" | "sceneSymbol"> | null | undefined) => Boolean(o && o.assetKind === "symbol" && o.sceneSymbol);
export const sceneSymbolOf = (library: ProjectLibrary | null | undefined, id: string | null | undefined) => {
  const def = id ? library?.symbols.find((item) => item.id === id) : undefined;
  return isSceneSymbol(def) ? def : null;
};

/** The scene's own list of objects and each scene symbol's. */
export const objectLists = (data: EditorData): Array<{ objects: EditorObject[] }> => [data, ...(data.library?.symbols || []).filter(isSceneSymbol)];

/**
 * Editing inside a scene symbol: the editor works on the symbol's own objects as if they were the scene's (same stage, same timeline).
 * `viewOf` is what it works on; `withView` puts the changed objects (and Library) back. Without a symbol both are the scene itself.
 * `group`: the symbol of drawings (or, inside a scene symbol, the group) that was entered: inside it the zoom, pan and turn of its row
 * (groupMotion) are left out, as an instance's own are inside a scene symbol; they stay saved and are there again outside. A ⌘G group
 * directly on the scene keeps showing its motion while it is open.
 */
const outerMotion = (objects: EditorObject[], inSymbol: boolean, group: string | null) => {
  const moved = group ? objects.find((o) => o.group === group && o.groupMotion && (inSymbol || o.symbolId)) : undefined;
  return moved?.groupMotion;
};
export function viewOf(data: EditorData, inside: string | null, group: string | null = null): EditorData {
  const def = sceneSymbolOf(data.library, inside);
  const view = def ? { ...data, objects: def.objects, backgroundImage: null } : data;
  if (!outerMotion(view.objects, Boolean(def), group)) return view;
  return { ...view, objects: view.objects.map((o) => { if (o.group !== group || !o.groupMotion) return o; const own = { ...o }; delete own.groupMotion; return own; }) };
}
export function withView(data: EditorData, seen: EditorData, inside: string | null, group: string | null = null): EditorData {
  const def = sceneSymbolOf(data.library, inside);
  const motion = outerMotion(def?.objects ?? data.objects, Boolean(def), group);
  const view = motion ? { ...seen, objects: seen.objects.map((o) => (o.group === group ? { ...o, groupMotion: motion } : o)) } : seen;
  if (!def) return view;
  const library = view.library || data.library!;
  return { ...view, objects: data.objects, backgroundImage: data.backgroundImage, library: { ...library, symbols: library.symbols.map((def) => (def.id === inside ? { ...def, objects: view.objects } : def)) } };
}

/** How many frames the symbol's own timeline has. */
export const symbolFrames = (def: LibrarySymbol) => Math.max(1, Math.round(Number(def.duration || 0) * sceneFps));
/** The symbol's own time (seconds, on its frames) an instance shows at scene time `seconds`: from the frame it starts at, looping
 *  (Animate's Graphic: Loop) or, played once, holding its last frame. */
export function symbolSeconds(o: EditorObject, def: LibrarySymbol, seconds: number): number {
  const frames = symbolFrames(def);
  const gone = Math.max(0, Math.floor((seconds - Math.max(0, Number(o.startTime || 0)) + Math.max(0, Number(o.sourceOffsetMs || 0)) / 1000) * sceneFps + 1e-3));
  return (o.loopMode === "once" ? Math.min(gone, frames - 1) : gone % frames) / sceneFps;
}

/** One symbol entered: `from` the instance it was opened on (null: from the Library), `playhead` the time outside it then. */
export type SymbolStep = { id: string; playhead: number; from: string | null };
/** The instances that lead from `objects` down to symbol `id`: the first way there is. */
function wayToSymbol(library: ProjectLibrary | undefined, objects: EditorObject[], id: string, depth = 0): EditorObject[] | null {
  if (depth > 12) return null;
  for (const o of objects) {
    const def = sceneSymbolOf(library, o.sceneSymbol);
    const way = def && (def.id === id ? [] : wayToSymbol(library, def.objects, id, depth + 1));
    if (way) return [o, ...way];
  }
  return null;
}
/**
 * The scene time (seconds) at which the first frame of the symbol that is open stands: the instance's start, less what it skips, and the
 * turn of a loop it was opened in. Null: the symbol is not on the scene.
 */
export function symbolShift(data: EditorData, path: SymbolStep[]): number | null {
  let objects = data.objects, shift = 0;
  const add = (o: EditorObject, def: LibrarySymbol & { objects: EditorObject[] }, outside: number | null) => {
    const start = Math.max(0, Number(o.startTime || 0)) - Math.max(0, Number(o.sourceOffsetMs || 0)) / 1000, frames = symbolFrames(def);
    const turns = outside === null || o.loopMode === "once" ? 0 : Math.max(0, Math.floor(Math.floor((outside - start) * sceneFps + 1e-3) / frames));
    shift += start + turns * frames / sceneFps;
    objects = def.objects;
  };
  for (const step of path) {
    const def = sceneSymbolOf(data.library, step.id), from = step.from && objects.find((o) => o.id === step.from);
    if (!def) return null;
    if (from) { add(from, def, step.playhead); continue; }
    const way = wayToSymbol(data.library, data.objects, step.id);
    if (!way) return null;
    shift = 0;
    for (const o of way) add(o, sceneSymbolOf(data.library, o.sceneSymbol)!, null);
  }
  return shift;
}
/** The scene's sounds heard while the open symbol shows, `startTime` counted from its first frame (below 0: it began before). */
export function soundsInside(data: EditorData, path: SymbolStep[], sceneSeconds: number): SceneSound[] {
  const shift = path.length ? symbolShift(data, path) : null, def = path.length ? sceneSymbolOf(data.library, path[path.length - 1].id) : null;
  if (shift === null || !def) return [];
  const until = Math.min(sceneSeconds - shift, symbolFrames(def) / sceneFps), tiny = 0.5 / sceneFps;
  return data.objects.filter((o) => o.type === "audio" && o.assetUrl).flatMap((o) => {
    const startTime = Math.max(0, Number(o.startTime || 0)) - shift, end = o.actionDurationMs ? startTime + o.actionDurationMs / 1000 : until;
    return startTime < until - tiny && end > tiny ? [{ ...o, startTime, outer: { shift, seconds: sceneSeconds, until } }] : [];
  });
}
/** The characters inside the scene symbols among `objects`, each with the instances that lead to it. */
export function charactersInside(library: ProjectLibrary | undefined, objects: EditorObject[], way: EditorObject[] = []): Array<{ character: EditorObject; way: EditorObject[] }> {
  if (way.length > 12) return [];
  return objects.flatMap((o) => {
    const def = o.hidden ? null : sceneSymbolOf(library, o.sceneSymbol);
    if (!def) return [];
    const there = [...way, o];
    // (The poses that follow one another on a layer are one character.)
    const own = def.objects.filter((one) => one.type === "character" && !one.hidden);
    const first = own.filter((one, i) => own.findIndex((other) => layerKeyOf(other) === layerKeyOf(one) && (other.characterId || other.id) === (one.characterId || one.id)) === i);
    return [...first.map((character) => ({ character, way: there })), ...charactersInside(library, def.objects, there)];
  });
}

/** Whether symbol `id` is, or somewhere inside it holds, symbol `other` (a symbol cannot go inside itself). */
export function holdsSymbol(library: ProjectLibrary | undefined, id: string, other: string, seen = new Set<string>()): boolean {
  if (id === other) return true;
  if (seen.has(id)) return false;
  seen.add(id);
  return (sceneSymbolOf(library, id)?.objects || []).some((o) => o.sceneSymbol && holdsSymbol(library, o.sceneSymbol, other, seen));
}

/** Everything with a time of its own on an object, `dt` seconds later: its frames, and what follows the scene's clock (mouths, its group's motion). */
export function shiftWhole(item: EditorObject, dt: number) {
  if (!dt) return;
  shiftObjectTimes(item, dt);
  const ms = dt * 1000;
  if (item.lipSync) item.lipSync = {
    ...item.lipSync,
    keys: item.lipSync.keys.map(([at, ...rest]): MouthKey => [at + ms, ...rest]),
    ...(item.lipSync.moods ? { moods: { ...item.lipSync.moods, keys: item.lipSync.moods.keys.map(([at, ...rest]): MoodKey => [at + ms, ...rest]) } } : {}),
    ...(item.lipSync.pitch ? { pitch: item.lipSync.pitch.map(([at, value]): [number, number] => [at + ms, value]) } : {}),
  };
  if (item.groupMotion?.keyframes) item.groupMotion = { ...item.groupMotion, keyframes: item.groupMotion.keyframes.map((key) => ({ ...key, time: Math.max(0, key.time + dt) })) };
}

const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A new instance of a scene symbol, its registration point at (x, y). */
export const symbolObject = (def: LibrarySymbol, x: number, y: number): EditorObject => ({
  id: newId("symbol-"), type: "prop", name: def.name, assetKind: "symbol", sceneSymbol: def.id, x, y, scale: 1, rotation: 0, opacity: 1,
  startTime: 0, actionDurationMs: symbolFrames(def) / sceneFps * 1000, loopMode: "loop", keyframes: [],
});

type Outer = { x: number; y: number; keyframes: CharacterKeyframe[]; still: (o: EditorObject) => EditorObject; at: (seconds: number) => CharacterTransform };
/**
 * The zoom, pan and turn (keyframes) a single row has when it is made a symbol. They stay on the row (the instance takes them over) and
 * what goes into the symbol stands still, as in Animate, where the tween stays on the layer. One object with keyframes, or one ⌘G group:
 * the symbol takes the group's place. Null: several rows, whose movements against each other belong inside.
 */
function rowMotion(data: EditorData, filled: EditorObject[]): Outer | null {
  const [first] = filled, group = first.group;
  if (group) {
    if (!filled.every((o) => o.group === group) || data.objects.filter((o) => o.group === group && o.type !== "empty").length !== filled.length) return null;
    const motion = filled.find((o) => o.groupMotion)?.groupMotion, keys = sortGroupKeyframes(motion?.keyframes || []);
    const still = (o: EditorObject) => { const own = { ...o }; delete own.groupMotion; delete own.group; delete own.groupName; delete own.symbolId; delete own.symbolTf; return own; };
    const x = Number(motion?.pivotX || 0), y = Number(motion?.pivotY || 0);
    return {
      x, y, still,
      keyframes: keys.map((key) => ({ id: key.id, time: key.time, x: x + Number(key.x || 0), y: y + Number(key.y || 0), scale: Number(key.scale ?? 1), rotation: Number(key.rotation || 0), stretchX: 1, stretchY: 1, look: true as const, generatedBy: "manual" as const, ...(key.tween !== undefined ? { tween: key.tween } : {}) })),
      at: (seconds) => { const pose = resolveGroupPose(motion, seconds); return { x: x + pose.x, y: y + pose.y, scale: pose.scale, rotation: pose.rotation }; },
    };
  }
  const keys = sortKeyframes(first.keyframes || []);
  if (filled.length !== 1 || !keys.length) return null;
  const base = objectLook(first), rest = keyLook(keys[0], base), { x, y } = keys[0];
  // (A stretch that changes along the way can't be told apart from the turn: it stays inside.)
  if (keys.some((key) => { const look = keyLook(key, base); return Math.abs(look.stretchX - rest.stretchX) > 1e-6 || Math.abs(look.stretchY - rest.stretchY) > 1e-6; })) return null;
  const outer = (look: { scale: number; rotation: number }) => ({ scale: look.scale / (rest.scale || 1), rotation: look.rotation - rest.rotation });
  return {
    x, y,
    still: (o) => (o === first ? { ...o, x, y, ...rest, keyframes: [], ...(keysOpacity(first) ? { opacity: 1 } : {}) } : o),
    keyframes: keys.map((key) => ({ ...key, ...(keysOpacity(first) ? { opacity: Number(key.opacity ?? first.opacity ?? 1) } : {}), ...outer(keyLook(key, base)), stretchX: 1, stretchY: 1, look: true as const })),
    at: (seconds) => { const now = resolveCharacterTransformAtTime(first, seconds); return { x: now.x, y: now.y, ...outer(now) }; },
  };
}
/** The box as it stands without that movement: twice the farthest side from the registration point, which is its middle. */
function stillBox(box: { left: number; top: number; width: number; height: number }, outer: Outer, seconds: number) {
  const now = outer.at(seconds), r = -now.rotation * Math.PI / 180;
  let width = 1, height = 1;
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const dx = (box.left + cx * box.width - now.x) / (now.scale || 1), dy = (box.top + cy * box.height - now.y) / (now.scale || 1);
    width = Math.max(width, 2 * Math.abs(dx * Math.cos(r) - dy * Math.sin(r)));
    height = Math.max(height, 2 * Math.abs(dx * Math.sin(r) + dy * Math.cos(r)));
  }
  return { x: outer.x, y: outer.y, width: Math.round(width), height: Math.round(height) };
}

/**
 * Convert to Symbol of the later keyframes of a layer: the layer whose earlier (or later) content stays, where the instance takes the
 * frames of what went into it, so the timeline keeps one row, split at the keyframe (Animate). The lowest such layer; none when the
 * instance's frames are taken there, or when putting it that low would change what covers what.
 */
function homeLayer(objects: EditorObject[], members: EditorObject[], ids: ReadonlySet<string>, instance: EditorObject, group: string | undefined) {
  const top = objects.indexOf(members[members.length - 1]);
  for (const key of new Set(members.map(layerKeyOf))) {
    const all = objects.filter((o) => layerKeyOf(o) === key && !ids.has(o.id));
    const rest = all.filter((o) => o.type !== "empty");
    if (!rest.length || rest.some((o) => o.type === "audio" || o.locked || o.group !== group || framesOverlap(o, instance))) continue;
    const from = objects.indexOf(rest[rest.length - 1]);
    if (objects.slice(from + 1, top).some((o) => !ids.has(o.id) && layerKeyOf(o) !== key && o.type !== "empty" && o.type !== "audio" && framesOverlap(o, instance))) continue;
    return { key, rest, blanks: all.filter((o) => o.type === "empty" && framesOverlap(o, instance)) };
  }
  return null;
}

/**
 * Convert to Symbol: the objects `ids` go into a new symbol and one instance stands in their place (at the place of the top one, on a
 * layer of its own). `box`: what they cover on the stage, its middle is the registration point; `stamp` makes the ids. Changes `data`;
 * nothing looks different. The movement a single row already had stays on the instance (rowMotion); `seconds`: when `box` was measured.
 */
export function makeSceneSymbol(data: EditorData, ids: ReadonlySet<string>, name: string, box: { left: number; top: number; width: number; height: number }, sceneSeconds: number, enteredGroup: string | null, stamp: string, seconds = 0) {
  const members = data.objects.filter((o) => ids.has(o.id));
  if (!members.some((o) => o.type !== "empty")) return null;
  const startOf = (o: EditorObject) => Math.max(0, Number(o.startTime || 0));
  const filled = members.filter((o) => o.type !== "empty");
  const start = Math.min(...filled.map(startOf));
  const end = Math.max(...filled.map((o) => (o.actionDurationMs ? startOf(o) + o.actionDurationMs / 1000 : sceneSeconds)), start + 1 / sceneFps);
  // Made inside a ⌘G group: the instance is in the group in their place (moved by it, as they were).
  const within = enteredGroup && members.every((o) => o.group === enteredGroup) ? members[0] : null;
  const moved = within ? null : rowMotion(data, filled), outer = moved?.keyframes.length ? moved : null;
  // Objects that ran on to the scene's end (no length of their own) end with it in here too.
  const def: LibrarySymbol = {
    id: `sym-${stamp}`, name, children: [], duration: end - start,
    ...(outer ? stillBox(box, outer, seconds) : { x: box.left + box.width / 2, y: box.top + box.height / 2, width: Math.max(1, box.width), height: Math.max(1, box.height) }),
    // (A blank keyframe after the last of the content is left out: inside, it would make the symbol run on empty.)
    objects: members.filter((o) => o.type !== "empty" || startOf(o) < end - 0.5 / sceneFps).map((o) => {
      const inside = moved ? { ...moved.still(o) } : { ...o };
      if (within) { delete inside.group; delete inside.groupName; delete inside.groupMotion; }
      if (!inside.actionDurationMs) inside.actionDurationMs = Math.max(1 / sceneFps, end - startOf(o)) * 1000;
      shiftWhole(inside, -start);
      return inside;
    }),
  };
  const instance: EditorObject = {
    ...symbolObject(def, def.x!, def.y!), id: `symbol-${stamp}`, startTime: start, actionDurationMs: (end - start) * 1000,
    ...(outer ? { keyframes: outer.keyframes } : {}),
    ...(within ? { group: within.group, groupName: within.groupName, ...(within.groupMotion ? { groupMotion: within.groupMotion } : {}) } : {}),
  };
  const home = homeLayer(data.objects, members, ids, instance, within?.group);
  const top = data.objects.indexOf(home ? home.rest[home.rest.length - 1] : members[members.length - 1]);
  const at = data.objects.slice(0, top + 1).filter((o) => !ids.has(o.id)).length;
  if (home) {
    const name = home.rest.find((o) => o.layerName)?.layerName;
    for (const o of home.rest) o.layer = home.key;
    instance.layer = home.key;
    if (name) instance.layerName = name;
  }
  // (A blank keyframe the instance now covers on that layer goes.)
  const covered = new Set(home?.blanks);
  data.objects = data.objects.filter((o) => !ids.has(o.id));
  data.objects.splice(at, 0, instance);
  data.objects = data.objects.filter((o) => !covered.has(o));
  data.library = { ...(data.library || { symbols: [] }), symbols: [...(data.library?.symbols || []), def] };
  return { def, instance };
}

/**
 * Break Apart (⇧⌘G) an instance: the symbol's objects are put on the scene where and when the instance shows them (its move, size, turn
 * and flip at `seconds` put on each of them; the symbol stays in the Library). Changes `data`; returns the new objects' ids.
 */
export function breakApart(data: EditorData, instance: EditorObject, placement: { x: number; y: number; scale: number; rotation: number; stretchX?: number; stretchY?: number; flipX?: boolean }, stamp: string): string[] {
  const def = sceneSymbolOf(data.library, instance.sceneSymbol);
  if (!def) return [];
  const start = Math.max(0, Number(instance.startTime || 0)), skipped = Math.max(0, Number(instance.sourceOffsetMs || 0)) / 1000;
  const until = instance.actionDurationMs ? start + instance.actionDurationMs / 1000 : Infinity;
  const stretch = Math.sqrt(Math.abs((placement.stretchX ?? 1) * (placement.stretchY ?? 1))) || 1;
  const k = (placement.scale || 1) * stretch, turn = (placement.rotation || 0) * Math.PI / 180, flip = Boolean(placement.flipX);
  const at = (x: number, y: number) => {
    const dx = (flip ? -1 : 1) * (x - Number(def.x || 0)) * k, dy = (y - Number(def.y || 0)) * k;
    return { x: placement.x + dx * Math.cos(turn) - dy * Math.sin(turn), y: placement.y + dx * Math.sin(turn) + dy * Math.cos(turn) };
  };
  const angle = (own: number) => (placement.rotation || 0) + (flip ? -own : own);
  // Layers, groups and objects of their own: another instance broken apart has its own too.
  const fresh = new Map<string, string>();
  const renew = (tag: string) => { if (!fresh.has(tag)) fresh.set(tag, `${tag.split("-")[0]}-${stamp}${fresh.size.toString(36)}`); return fresh.get(tag)!; };
  const pieces = def.objects.flatMap((o): EditorObject[] => {
    const item: EditorObject = JSON.parse(JSON.stringify({ ...o, nativePose: undefined }));
    if (o.nativePose) item.nativePose = o.nativePose;
    // (An object without a layer tag is a layer by its own id.)
    item.id = renew(o.id);
    if (item.layer) item.layer = renew(item.layer);
    if (item.group) item.group = renew(item.group);
    if (item.shapeGroup) item.shapeGroup = renew(item.shapeGroup);
    shiftWhole(item, start - skipped);
    const from = Math.max(0, Number(o.startTime || 0)) + start - skipped, to = Math.min(until, item.actionDurationMs ? from + item.actionDurationMs / 1000 : until);
    if (to - Math.max(start, from) < 0.5 / sceneFps) return [];
    if (from < start) { if (item.type === "character" || item.sceneSymbol) item.sourceOffsetMs = Number(item.sourceOffsetMs || 0) + (start - from) * 1000; item.startTime = start; }
    if (Number.isFinite(to)) item.actionDurationMs = (to - Math.max(start, from)) * 1000;
    Object.assign(item, at(Number(o.x || 0), Number(o.y || 0)), { scale: Number(o.scale || 1) * k, rotation: angle(Number(o.rotation || 0)) });
    if (flip) item.flipX = !o.flipX;
    if (item.keyframes) item.keyframes = item.keyframes.map((key) => ({ ...key, ...at(key.x, key.y), ...(key.look ? { scale: Number(key.scale ?? 1) * k, rotation: angle(Number(key.rotation || 0)) } : {}) }));
    if (item.groupMotion) {
      // The group's own motion happens about its pivot, in the symbol's axes: they are turned and sized with it.
      const motion = item.groupMotion, pivot = motion.pivotX != null && motion.pivotY != null ? at(motion.pivotX, motion.pivotY) : null;
      item.groupMotion = { ...motion, ...(pivot ? { pivotX: pivot.x, pivotY: pivot.y } : {}),
        ...(motion.keyframes ? { keyframes: motion.keyframes.map((key) => {
          const dx = (flip ? -1 : 1) * key.x * k, dy = key.y * k;
          return { ...key, x: dx * Math.cos(turn) - dy * Math.sin(turn), y: dx * Math.sin(turn) + dy * Math.cos(turn), rotation: flip ? -key.rotation : key.rotation };
        }) } : {}) };
    }
    return [item];
  });
  const index = data.objects.indexOf(instance);
  data.objects.splice(index, 1, ...pieces);
  return pieces.filter((o) => o.type !== "empty").map((o) => o.id);
}

/** A copy of a scene symbol's objects with ids, layers and groups of their own (Duplicate in the Library). */
export function freshObjects(objects: EditorObject[], stamp: string): EditorObject[] {
  const fresh = new Map<string, string>();
  const renew = (tag: string) => { if (!fresh.has(tag)) fresh.set(tag, `${tag.split("-")[0]}-${stamp}${fresh.size.toString(36)}`); return fresh.get(tag)!; };
  return objects.map((o) => {
    const item: EditorObject = JSON.parse(JSON.stringify({ ...o, nativePose: undefined }));
    if (o.nativePose) item.nativePose = o.nativePose;
    item.id = renew(o.id);
    for (const tag of ["layer", "group", "shapeGroup"] as const) if (item[tag]) item[tag] = renew(item[tag]!);
    return item;
  });
}

/** The scene symbols these objects show (and the symbols inside those), for a copy that goes to another scene. */
export function symbolsUsed(library: ProjectLibrary | undefined, objects: EditorObject[]): LibrarySymbol[] {
  const found = new Map<string, LibrarySymbol>();
  const look = (list: EditorObject[]) => {
    for (const o of list) {
      const def = library?.symbols.find((item) => item.id === (o.sceneSymbol || o.symbolId));
      if (!def || found.has(def.id)) continue;
      found.set(def.id, def);
      look(def.objects || []);
    }
  };
  look(objects);
  return [...found.values()];
}
