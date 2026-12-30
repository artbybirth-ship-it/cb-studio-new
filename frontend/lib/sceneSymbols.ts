/**
 * Scene symbols: Convert to Symbol (F8) on anything on the stage (characters, drawings, text, pictures, backgrounds, groups, other
 * symbols), as Animate makes a graphic symbol of whole layers.
 *
 * The symbol keeps those objects as they were (LibrarySymbol.objects: the stage's own places, times counted from the symbol's first
 * frame) with a timeline of its own (`duration`). An instance on the stage is one object (type "prop", assetKind "symbol", sceneSymbol:
 * the symbol's id): it moves, sizes, turns, gets keyframes and tweens and sits on a layer like a character. The scene engine draws the
 * symbol's objects in its place (lib/scene/render drawSymbol). Drawings alone keep the older kind of symbol (lib/symbols).
 */
import type { EditorData, EditorObject, LibrarySymbol, ProjectLibrary } from "@/types";
import { sceneFps } from "./frameRate";
import { shiftObjectTimes } from "./layerSplit";
import type { MouthKey } from "./lipsync/mouth";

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
 */
export function viewOf(data: EditorData, inside: string | null): EditorData {
  const def = sceneSymbolOf(data.library, inside);
  return def ? { ...data, objects: def.objects, backgroundImage: null } : data;
}
export function withView(data: EditorData, view: EditorData, inside: string | null): EditorData {
  if (!sceneSymbolOf(data.library, inside)) return view;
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

/**
 * Convert to Symbol: the objects `ids` go into a new symbol and one instance stands in their place (at the place of the top one, on a
 * layer of its own). `box`: what they cover on the stage, its middle is the registration point; `stamp` makes the ids. Changes `data`;
 * nothing looks different.
 */
export function makeSceneSymbol(data: EditorData, ids: ReadonlySet<string>, name: string, box: { left: number; top: number; width: number; height: number }, sceneSeconds: number, enteredGroup: string | null, stamp: string) {
  const members = data.objects.filter((o) => ids.has(o.id));
  if (!members.some((o) => o.type !== "empty")) return null;
  const startOf = (o: EditorObject) => Math.max(0, Number(o.startTime || 0));
  const filled = members.filter((o) => o.type !== "empty");
  const start = Math.min(...filled.map(startOf));
  const end = Math.max(...filled.map((o) => (o.actionDurationMs ? startOf(o) + o.actionDurationMs / 1000 : sceneSeconds)), start + 1 / sceneFps);
  // Made inside a ⌘G group: the instance is in the group in their place (moved by it, as they were).
  const within = enteredGroup && members.every((o) => o.group === enteredGroup) ? members[0] : null;
  // Objects that ran on to the scene's end (no length of their own) end with it in here too.
  const def: LibrarySymbol = {
    id: `sym-${stamp}`, name, children: [], duration: end - start,
    x: box.left + box.width / 2, y: box.top + box.height / 2, width: Math.max(1, box.width), height: Math.max(1, box.height),
    objects: members.map((o) => {
      const inside = { ...o };
      if (within) { delete inside.group; delete inside.groupName; delete inside.groupMotion; }
      if (!inside.actionDurationMs) inside.actionDurationMs = Math.max(1 / sceneFps, end - startOf(o)) * 1000;
      shiftWhole(inside, -start);
      return inside;
    }),
  };
  const instance: EditorObject = {
    ...symbolObject(def, def.x!, def.y!), id: `symbol-${stamp}`, startTime: start, actionDurationMs: (end - start) * 1000,
    ...(within ? { group: within.group, groupName: within.groupName, ...(within.groupMotion ? { groupMotion: within.groupMotion } : {}) } : {}),
  };
  const top = data.objects.indexOf(members[members.length - 1]);
  const at = data.objects.slice(0, top + 1).filter((o) => !ids.has(o.id)).length;
  data.objects = data.objects.filter((o) => !ids.has(o.id));
  data.objects.splice(at, 0, instance);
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
