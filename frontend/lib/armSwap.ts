/**
 * Group swap (the user, 29 Dec 2026): the arm parts picked together (the whole arm, or the forearm and hand, both hands…) are shown as one
 * moving card for each pose of the character, just those parts, and swapped together with their movement. The movement starts on the frame
 * shown (what is before stays), and the pose is made longer when the movement is. A whole arm is joined at the shoulder the pose has there;
 * of a part of an arm every frame is joined: a new forearm hangs on the pose's own elbow, the pose's own hand on a new forearm (jointed).
 *
 * Which parts are an arm: by their names when they have them ("Left Forearm", or named in Auto rig), else by how a body is jointed. Most
 * characters have no names ("Symbol 38"), but their transformation points sit on the joints: an arm is three parts, each one's joint at the
 * far end of the one before, the first one's on the upper body. The character's left is on the viewer's right (on the left from behind).
 *
 * An arm part is often on two layers of its pose: one in front of the body for the gesture, one behind it for the rest, each empty while the
 * other shows. So each part is followed from layer to layer over the whole pose (a Track), and what is swapped in is again in front of or
 * behind the body and the head when it was in its own pose.
 *
 * Arms of other characters too (the user, 29 Dec 2026): sized so that they reach as far as this character's own (armReach), in its skin and
 * sleeve colours (lib/swapColours armColourMatch).
 */
import type { Html5CharacterLibraryCharacter, RigNames } from "./html5CharacterCatalog";
import type { FlaDocument, FlaElement, InstanceElement, Keyframe, Layer, Matrix, Timeline } from "./fla/xfl";
import type { NativeLoaded } from "./native/loadDoc";
import type { NativeRenderer } from "./native/render";
import { insertKeyframe, insertLayer, resolveElements } from "./native/ops";
import { easeFunction, layerStateAt } from "./native/evaluate";
import { poseScale } from "./native/library";
import { inkBox } from "./poseThumbs";
import { isPathItem, nameFromFile, namesOfPose, placeKey } from "./rig";
import { ownBoxCached, poseLoadOf, type Box, type SwapContext, type SwapPlayer } from "./swapParts";

export type Side = "Left" | "Right";
const SIDES: Side[] = ["Left", "Right"];
export type ArmRole = "Shoulder" | "Wrist" | "Hand";
/** From the body outwards: the first one a pose has is where its arm is joined on. */
export const ARM_ROLES: ArmRole[] = ["Shoulder", "Wrist", "Hand"];
/** A place in the pose's timeline: a layer and the part's number in its keyframes. */
export type Place = { layer: number; el: number };
/** Where a part is from frame `from` up to (not with) `to`. */
export type Run = Place & { from: number; to: number };
/** One arm part through the pose. "Extra": something only the gesture has (a folded sleeve, fingers in front), which goes with the arm. */
export type Track = { role: ArmRole | "Extra"; runs: Run[] };
export type Arm = { side: Side; tracks: Track[] };
/** The arms of a pose, and the layers of the body and the head, which arms are in front of or behind (null: not found). */
export type PoseArms = { Left: Arm | null; Right: Arm | null; torso: number | null; head: number | null; length: number };
/** One part of an arm on one frame; x, y: its transformation point (the joint). */
export type ArmPart = Place & { role: ArmRole; item: string; element: InstanceElement; x: number; y: number };

/** Which parts are swapped, on each side ("the left forearm and hand"). */
export type ArmWant = Partial<Record<Side, ArmRole[]>>;
export const wantedRoles = (want: ArmWant, side: Side): ArmRole[] => ARM_ROLES.filter((role) => want[side]?.includes(role));
export const wantKey = (want: ArmWant): string => SIDES.map((side) => `${side}:${wantedRoles(want, side).join("+")}`).join(" ");
export const wantCount = (want: ArmWant): number => SIDES.reduce((sum, side) => sum + wantedRoles(want, side).length, 0);
const PART_NAMES: Record<ArmRole, string> = { Shoulder: "Upper Arm", Wrist: "Forearm", Hand: "Hand" };
/** "Left Arm", "Left Forearm + Hand", "Both Hands", "Left Arm, Right Hand". */
export function wantName(want: ArmWant): string {
  const one = (roles: ArmRole[]) => (roles.length === 3 ? "Arm" : roles.map((role) => PART_NAMES[role]).join(" + "));
  const [left, right] = SIDES.map((side) => one(wantedRoles(want, side)));
  if (left && left === right) return `Both ${left.split(" + ").map((name) => `${name}s`).join(" + ")}`;
  return [left && `Left ${left}`, right && `Right ${right}`].filter(Boolean).join(", ");
}

type TimelineOf = (item: string) => Timeline | undefined;
type Point = [number, number];
/** A part's drawing, in its own space (null: nothing drawn). */
export type Measure = (element: InstanceElement) => Box | null;
const apply = (m: Matrix, [x, y]: Point): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const undo = (m: Matrix, [x, y]: Point): Point => {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9, dx = x - m[4], dy = y - m[5];
  return [(m[3] * dx - m[2] * dy) / det, (m[0] * dy - m[1] * dx) / det];
};
const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const flipped = (m: Matrix) => m[0] * m[3] - m[1] * m[2] < 0;
const lengthOf = (layers: Layer[]) => Math.max(1, ...layers.flatMap((layer) => layer.frames.map((k) => k.i + k.d)));
export const isBackView = (poseName: string) => /back/i.test(poseName);

// ---------- finding the arms on one frame
type Piece = Place & { item: string; element: InstanceElement; name: string; joint: Point; box: Box; long: number; area: number; middle: Point };
/** The pose's own parts at `frame`. Layers switched off in the file are left out. */
function piecesAt(timelineOf: TimelineOf, poseItem: string, names: RigNames, frame: number, measure: Measure): Piece[] {
  const timeline = timelineOf(poseItem);
  if (!timeline) return [];
  const pose = namesOfPose(timelineOf, poseItem, names);
  return timeline.layers.flatMap((layer, li) => {
    if (layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || layer.hidden) return [];
    return resolveElements(layer, frame).flatMap((element, el): Piece[] => {
      if (element.k !== "instance" || element.movedUp || isPathItem(element.item)) return [];
      const box = measure(element);
      if (!box || box.w <= 0 || box.h <= 0) return [];
      const m = element.m, w = box.w * Math.hypot(m[0], m[1]), h = box.h * Math.hypot(m[2], m[3]);
      const name = nameFromFile(pose.part(poseItem, placeKey(timeline.layers, li, el), element.item)) || "";
      return [{ layer: li, el, item: element.item, element, name, joint: apply(m, element.pivot), box, long: Math.max(w, h), area: w * h, middle: apply(m, [box.x + box.w / 2, box.y + box.h / 2]) }];
    });
  });
}
/** The point is on the part's drawing (or this near it, as a share of its longer side). */
const on = (piece: Piece, point: Point, margin: number): boolean => {
  const [x, y] = undo(piece.element.m, point), { box } = piece, r = margin * Math.max(box.w, box.h);
  return x >= box.x - r && x <= box.x + box.w + r && y >= box.y - r && y <= box.y + box.h + r;
};
/** How well `next` hangs on the far end of `piece` (0: it does not). */
function hangs(piece: Piece, next: Piece): number {
  if (piece === next || !on(piece, piece.joint, 0.12) || !on(piece, next.joint, 0.12)) return 0;
  const ratio = next.long / piece.long;
  if (ratio < 0.25 || ratio > 2.6) return 0;
  const reach = far(piece.joint, next.joint) / piece.long;
  if (reach < 0.35) return 0;
  // The two joints are at opposite ends of the drawing.
  const a = [piece.joint[0] - piece.middle[0], piece.joint[1] - piece.middle[1]], b = [next.joint[0] - piece.middle[0], next.joint[1] - piece.middle[1]];
  return a[0] * b[0] + a[1] * b[1] < 0 ? Math.min(1, reach) : 0;
}
/** The parts the others may be joined to, the likeliest first: big, with the most joints on them (a wide leg can come before the body). */
function bodiesOf(pieces: Piece[]): Piece[] {
  const named = pieces.find((piece) => piece.name === "Torso");
  if (named) return [named];
  return pieces.map((piece) => ({ piece, joints: pieces.filter((other) => other !== piece && on(piece, other.joint, 0.03)).length }))
    .filter(({ joints }) => joints >= 2).sort((a, b) => b.piece.area * b.joints - a.piece.area * a.joints).slice(0, 4).map(({ piece }) => piece);
}
/** The number in a made-up name ("Symbol 38 copy 2": 38): the parts of a limb were mostly made one after another. */
const madeNumber = (item: string) => { const n = /(\d+)(?:\s*copy.*)?$/i.exec(item.split("/").pop() || ""); return n ? Number(n[1]) : null; };
type Found = Record<Side, Partial<Record<ArmRole, Piece>>>;

/** The arms by the names of their parts. */
function byName(pieces: Piece[], torso: Piece | null, back: boolean): Found {
  const out: Found = { Left: {}, Right: {} };
  for (const role of ARM_ROLES) {
    const found = pieces.flatMap((piece) => {
      const match = /^(?:(Left|Right) )?(Shoulder|Wrist|Hand)$/.exec(piece.name);
      return match && match[2] === role ? [{ piece, side: match[1] as Side | undefined }] : [];
    });
    if (!found.length) continue;
    const left = found.find((f) => f.side === "Left"), right = found.find((f) => f.side === "Right");
    if (found.length === 1) out[found[0].side ?? (torso && (found[0].piece.joint[0] > torso.middle[0]) !== back ? "Left" : "Right")][role] = found[0].piece;
    else if (left && right) { out.Left[role] = left.piece; out.Right[role] = right.piece; }
    else {
      // Both called the same ("Left Hand" drawn once and flipped for the other side): by where they are.
      const byPlace = found.map((f) => f.piece).sort((a, b) => (back ? a.joint[0] - b.joint[0] : b.joint[0] - a.joint[0]));
      out.Left[role] = byPlace[0]; out.Right[role] = byPlace[byPlace.length - 1];
    }
  }
  return out;
}

type Limb = { parts: [Piece, Piece, Piece]; score: number };
/** Every three parts jointed as a limb whose first joint is on the upper body. */
function limbsOf(pieces: Piece[], torso: Piece): Limb[] {
  const limbs: Limb[] = [], small = pieces.filter((piece) => piece !== torso && piece.area < torso.area * 0.6);
  const ys = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => apply(torso.element.m, [torso.box.x + torso.box.w * u, torso.box.y + torso.box.h * v])[1]);
  const top = Math.min(...ys), tall = Math.max(...ys) - top;
  for (const a of small) {
    if (!on(torso, a.joint, 0.12) || a.joint[1] > top + tall * 0.5) continue;
    for (const b of small) {
      const first = hangs(a, b);
      if (!first) continue;
      for (const c of small) {
        if (c === a) continue;
        const second = hangs(b, c);
        if (!second || c.long > a.long * 1.3 || far(a.joint, c.joint) < 1) continue;
        let score = first + second;
        const numbers = [a, b, c].map((piece) => madeNumber(piece.item));
        if (numbers.every((n) => n != null) && Math.max(...numbers as number[]) - Math.min(...numbers as number[]) <= 4) score += 0.35;
        // Flipped the same way, as the parts of one limb are.
        if (flipped(a.element.m) === flipped(b.element.m) && flipped(b.element.m) === flipped(c.element.m)) score += 0.2;
        // (A thigh behind the forearm is no hand; a tray held in one can be this big, but then nothing else fits better.)
        if (c.long > b.long * 1.25) score -= 0.3;
        // (Nor is a round knee under the elbow a forearm, which is slim.)
        score -= (0.15 * b.area) / (b.long * b.long);
        score += 0.25 * (1 - Math.min(1, Math.abs(Math.log(b.long / a.long))));
        limbs.push({ parts: [a, b, c], score });
      }
    }
  }
  return limbs.sort((x, y) => y.score - x.score);
}
/** The arms by how the body is jointed: the best two limbs on the upper body that share no part. */
function byJoints(pieces: Piece[], torso: Piece, back: boolean): { found: Found; score: number } {
  const out: Found = { Left: {}, Right: {} };
  const limbs = limbsOf(pieces, torso);
  let pair: Limb[] = limbs.slice(0, 1), best = pair[0]?.score ?? 0;
  for (let i = 0; i < limbs.length; i += 1) for (let j = i + 1; j < limbs.length; j += 1) {
    if (limbs[i].parts.some((part) => limbs[j].parts.includes(part))) continue;
    // Two arms are about as long as each other.
    const reach = (limb: Limb) => limb.parts[0].long + limb.parts[1].long;
    const score = limbs[i].score + limbs[j].score - 0.8 * Math.abs(Math.log(reach(limbs[i]) / reach(limbs[j])));
    if (score > best) { best = score; pair = [limbs[i], limbs[j]]; }
  }
  const set = (side: Side, limb: Limb) => ARM_ROLES.forEach((role, i) => { out[side][role] = limb.parts[i]; });
  if (pair.length === 2) {
    pair.sort((x, y) => (back ? x.parts[0].joint[0] - y.parts[0].joint[0] : y.parts[0].joint[0] - x.parts[0].joint[0]));
    set("Left", pair[0]); set("Right", pair[1]);
  } else if (pair.length === 1) set((pair[0].parts[0].joint[0] > torso.middle[0]) !== back ? "Left" : "Right", pair[0]);
  return { found: out, score: best };
}
/** The parts picked on the stage as an arm, when the pose's own arms could not be told: put in the order they hang on each other. */
function byPicks(pieces: Piece[], picks: Place[], torso: Piece | null, back: boolean): Found {
  const out: Found = { Left: {}, Right: {} };
  const parts = pieces.filter((piece) => piece !== torso && picks.some((pick) => pick.layer === piece.layer && pick.el === piece.el));
  if (parts.length < 2 || parts.length > 3) return out;
  let order: Piece[] | null = null, top = 0;
  const go = (chain: Piece[], score: number) => {
    if (chain.length === parts.length) { if (score > top) { top = score; order = chain; } return; }
    for (const part of parts) { if (chain.includes(part)) continue; const s = chain.length ? hangs(chain[chain.length - 1], part) : 1; if (s) go([...chain, part], score + s); }
  };
  go([], 0);
  if (!order) return out;
  // (A leg hangs from the lower half.)
  const heights = pieces.map((p) => p.middle[1]), half = torso ? torso.middle[1] : (Math.min(...heights) + Math.max(...heights)) / 2;
  if ((order as Piece[])[0].joint[1] > half) return out;
  const chain = order as Piece[], centre = torso ? torso.middle[0] : pieces.reduce((sum, p) => sum + p.middle[0], 0) / pieces.length;
  const side: Side = (chain[0].joint[0] > centre) !== back ? "Left" : "Right";
  (chain.length === 3 ? ARM_ROLES : ARM_ROLES.slice(1)).forEach((role, i) => { out[side][role] = chain[i]; });
  return out;
}

// ---------- following the parts from layer to layer
type Follow = { side: Side; role: ArmRole; at: Place | null; item: string; flip: boolean; joint: Point; reach: number; runs: Run[] };
const jointOf = (el: FlaElement): Point | null => (el.k === "instance" ? apply(el.m, el.pivot) : null);
/**
 * Where each part is over the whole pose, starting from where it was found (`found`, on frame `start`). It stays on its layer while that
 * shows something; when the layer empties it goes on with what comes up on another layer that moment: the same symbol, else the nearest part.
 */
function follow(timeline: Timeline, found: Found, start: number, length: number): { arms: Record<Side, Follow[]>; extras: Array<{ side: Side; run: Run }> } {
  const { layers } = timeline;
  const cuts = [...new Set([0, length, ...layers.flatMap((layer) => (layer.type === "folder" ? [] : layer.frames.flatMap((k) => [k.i, k.i + k.d])))])].filter((f) => f >= 0 && f <= length).sort((a, b) => a - b);
  const spans = cuts.slice(0, -1).map((from, i) => ({ from, to: cuts[i + 1] }));
  const usable = layers.map((layer) => !(layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || layer.hidden));
  // (What shows in a span doesn't change but by tweens: the first and last frame tell where each part starts and ends up.)
  const shows = (layer: number, span: number) => (usable[layer] && spans[span] ? layerStateAt(layers[layer], spans[span].from)?.key.elements ?? [] : []);
  const first = Math.max(0, spans.findIndex((s) => start >= s.from && start < s.to));
  const all: Follow[] = SIDES.flatMap((side) => {
    const parts = ARM_ROLES.flatMap((role) => (found[side][role] ? [{ role, piece: found[side][role]! }] : []));
    const reach = parts.reduce((sum, { piece }) => sum + piece.long, 0) || 1;
    return parts.map(({ role, piece }) => ({ side, role, at: { layer: piece.layer, el: piece.el }, item: piece.item, flip: flipped(piece.element.m), joint: piece.joint, reach, runs: [] }));
  });
  const switched: Array<{ side: Side; span: number }> = [];
  const extras: Array<{ side: Side; run: Run }> = [];
  for (const step of [1, -1]) {
    for (const part of all) { const piece = found[part.side][part.role]!; part.at = { layer: piece.layer, el: piece.el }; part.joint = piece.joint; }
    for (let i = step > 0 ? first : first - 1; i >= 0 && i < spans.length; i += step) {
      const { from, to } = spans[i], near = step > 0 ? from : to - 1, end = step > 0 ? to - 1 : from;
      const lost = all.filter((part) => {
        if (part.at && shows(part.at.layer, i)[part.at.el]) return false;
        if (part.at) switched.push({ side: part.side, span: i });
        part.at = null;
        return true;
      });
      const taken = new Set(all.filter((part) => part.at).map((part) => `${part.at!.layer}|${part.at!.el}`));
      const options = lost.length ? layers.flatMap((_, li) => shows(li, i).flatMap((el, e) => {
        // (Something that was there before is another part.)
        if (taken.has(`${li}|${e}`) || shows(li, i - step)[e]) return [];
        const now = resolveElements(layers[li], near)[e], joint = now && jointOf(now);
        return now && joint && now.k === "instance" ? [{ place: { layer: li, el: e }, el: now, joint }] : [];
      })) : [];
      const pairs = lost.flatMap((part) => options.flatMap((option) => {
        const same = option.el.item === part.item, d = far(option.joint, part.joint) / part.reach;
        if (d > (same ? 1.6 : 0.3)) return [];
        return [{ part, option, cost: d + (same ? 0 : 1) + (flipped(option.el.m) === part.flip ? 0 : 0.4) }];
      })).sort((a, b) => a.cost - b.cost);
      for (const { part, option } of pairs) {
        const id = `${option.place.layer}|${option.place.el}`;
        if (part.at || taken.has(id)) continue;
        part.at = option.place; part.item = option.el.item; taken.add(id);
        switched.push({ side: part.side, span: i });
      }
      for (const part of all) {
        if (!part.at) continue;
        const last = resolveElements(layers[part.at.layer], end)[part.at.el], joint = last && jointOf(last);
        if (joint) part.joint = joint;
        part.runs.push({ ...part.at, from, to });
      }
    }
  }
  const join = (runs: Run[]) => runs.sort((a, b) => a.from - b.from).reduce<Run[]>((out, run) => {
    const last = out[out.length - 1];
    if (last && last.to === run.from && last.layer === run.layer && last.el === run.el) last.to = run.to; else out.push({ ...run });
    return out;
  }, []);
  for (const part of all) part.runs = join(part.runs);
  // What comes up together with a change of layer and is gone again later, close to one of the arms: it belongs to that gesture.
  const mine = new Set(all.flatMap((part) => part.runs.map((run) => `${run.layer}`)));
  layers.forEach((layer, li) => {
    if (!usable[li] || mine.has(String(li)) || shows(li, first).length) return;
    const runs: Array<{ side: Side; run: Run }> = [];
    for (let i = 0; i < spans.length; i += 1) {
      shows(li, i).forEach((_, e) => {
        const open = runs.find(({ run }) => run.el === e && run.to === spans[i].from);
        if (open) { open.run.to = spans[i].to; return; }
        const sides = [...new Set(switched.filter((s) => Math.abs(spans[s.span].from - spans[i].from) <= 1).map((s) => s.side))];
        const now = resolveElements(layer, spans[i].from)[e], at = now && jointOf(now);
        if (!sides.length || !at) return;
        const distance = (side: Side) => {
          const joints = all.filter((part) => part.side === side).flatMap((part) => { const run = part.runs.find((r) => spans[i].from >= r.from && spans[i].from < r.to), el = run && resolveElements(layers[run.layer], spans[i].from)[run.el], p = el && jointOf(el); return p ? [p] : []; });
          let d = Infinity;
          joints.forEach((p, n) => { d = Math.min(d, far(p, at)); const q = joints[n + 1]; if (q) { const len = far(p, q) || 1, t = Math.max(0, Math.min(1, ((at[0] - p[0]) * (q[0] - p[0]) + (at[1] - p[1]) * (q[1] - p[1])) / (len * len))); d = Math.min(d, far(at, [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])); } });
          return d;
        };
        const side = sides.sort((a, b) => distance(a) - distance(b))[0], reach = all.find((part) => part.side === side)!.reach;
        if (distance(side) < reach * 0.3) runs.push({ side, run: { layer: li, el: e, ...spans[i] } });
      });
    }
    extras.push(...runs);
  });
  return { arms: { Left: all.filter((part) => part.side === "Left"), Right: all.filter((part) => part.side === "Right") }, extras };
}

// ---------- the marks a swap leaves
type Marked = FlaElement & { armPart?: string };
/** Marks what every part of the arms, the body and the head is, on every keyframe (the marks there were are made anew). */
export function markArms(timeline: Timeline, arms: PoseArms): Timeline {
  const runs = SIDES.flatMap((side) => (arms[side]?.tracks ?? []).flatMap((track) => track.runs.map((run) => ({ ...run, as: `${side} ${track.role}` }))));
  return { ...timeline, layers: timeline.layers.map((layer, li) => {
    if (layer.type === "folder") return layer;
    const here = runs.filter((run) => run.layer === li), body = li === arms.torso ? "Torso" : li === arms.head ? "Head" : undefined;
    let changed = false;
    const frames = layer.frames.map((k) => ({ ...k, elements: k.elements.map((element, e) => {
      const { armPart: was, ...plain } = element as Marked, as = here.find((run) => run.el === e && k.i < run.to && k.i + k.d > run.from)?.as ?? (e === 0 ? body : undefined);
      if (as === was) return element;
      changed = true;
      return (as ? { ...plain, armPart: as } : plain) as FlaElement;
    }) }));
    return changed ? { ...layer, frames } : layer;
  }) };
}
/** The arms as an earlier swap marked them (null: no marks). */
export function markedArms(timeline: Timeline): PoseArms | null {
  const out: PoseArms = { Left: null, Right: null, torso: null, head: null, length: lengthOf(timeline.layers) };
  const tracks = new Map<string, Track>();
  timeline.layers.forEach((layer, li) => {
    if (layer.type === "folder") return;
    for (const k of layer.frames) k.elements.forEach((element, el) => {
      const as = (element as Marked).armPart;
      if (!as) return;
      if (as === "Torso") { out.torso ??= li; return; }
      if (as === "Head") { out.head ??= li; return; }
      const [side, role] = as.split(" ") as [Side, Track["role"]], id = role === "Extra" ? `${as}|${li}|${el}` : as;
      const { runs } = tracks.get(id) ?? tracks.set(id, { role, runs: [] }).get(id)!, last = runs[runs.length - 1];
      if (last && last.layer === li && last.el === el && last.to === k.i) last.to = k.i + k.d; else runs.push({ layer: li, el, from: k.i, to: k.i + k.d });
      out[side] ??= { side, tracks: [] };
    });
  });
  if (!tracks.size) return null;
  for (const [id, track] of tracks) { track.runs.sort((a, b) => a.from - b.from); out[id.startsWith("Left") ? "Left" : "Right"]!.tracks.push(track); }
  // (In the order of the roles, as they are found.)
  for (const side of SIDES) out[side]?.tracks.sort((a, b) => [...ARM_ROLES, "Extra"].indexOf(a.role) - [...ARM_ROLES, "Extra"].indexOf(b.role));
  return out;
}

/**
 * The arms of a pose. `frame`: the frame that matters most (the one shown); others are looked at when the arms can't be told there (hands
 * folded, one behind the body). `picks`: the parts picked, taken as an arm when nothing else tells.
 */
export function findArms(timelineOf: TimelineOf, poseItem: string, names: RigNames, measure: Measure, { frame = 0, back = false, picks = [] }: { frame?: number; back?: boolean; picks?: Place[] } = {}): PoseArms {
  const timeline = timelineOf(poseItem), nothing: PoseArms = { Left: null, Right: null, torso: null, head: null, length: 1 };
  if (!timeline) return nothing;
  const length = lengthOf(timeline.layers);
  const count = (arms: PoseArms) => SIDES.reduce((sum, side) => sum + (arms[side] ? armPartsAt(arms[side]!, timeline, frame).length : 0), 0);
  const total = (found: Found) => SIDES.reduce((sum, side) => sum + Object.keys(found[side]).length, 0);
  // Marked by an earlier swap: as marked, while its arms are whole on this frame (and hold the parts picked, when several are).
  const marked = markedArms(timeline);
  if (marked) {
    const parts = SIDES.flatMap((side) => (marked[side] ? [armPartsAt(marked[side]!, timeline, frame)] : []));
    if (parts.some((list) => list.length === 3) && parts.every((list) => list.length === 3 || !list.length)) {
      if (picks.length < 2 || parts.length === 2 || parts.flat().filter((part) => picks.some((pick) => pick.layer === part.layer && pick.el === part.el)).length > 1) return marked;
    }
  }
  let best = nothing, top = 0;
  for (const at of [...new Set([frame, 0, Math.floor(length / 2), Math.floor(length / 4), length - 1])]) {
    if (at < 0 || at >= length) continue;
    const pieces = piecesAt(timelineOf, poseItem, names, at, measure), bodies = bodiesOf(pieces);
    let torso: Piece | null = bodies[0] ?? null, jointed: Found = { Left: {}, Right: {} }, score = 0;
    // The body is the one the best arms hang on.
    if (total(byName(pieces, torso, back)) < 6) for (const body of bodies) { const made = byJoints(pieces, body, back); if (made.score > score + 0.05) { score = made.score; jointed = made.found; torso = body; } }
    const named = byName(pieces, torso, back);
    // Each arm the way that tells more of it (the names, when as good).
    let found = total(named) >= total(jointed) ? named : jointed;
    // Parts picked that are not of an arm found so: they are the arm, when they hang on each other like one.
    const holds = (side: Side) => Object.values(found[side]).filter((piece) => picks.some((pick) => pick.layer === piece.layer && pick.el === piece.el)).length > 1;
    if (at === frame && picks.length > 1 && !SIDES.some(holds)) { const picked = byPicks(pieces, picks, torso, back); if (total(picked)) found = picked; }
    if (!total(found)) continue;
    const { arms, extras } = follow(timeline, found, at, length);
    const armParts = new Set(SIDES.flatMap((side) => Object.values(found[side])));
    const head = torso && pieces.filter((piece) => piece !== torso && !armParts.has(piece) && piece.middle[1] < torso.middle[1] && piece.area > torso.area * 0.08 && !on(torso, piece.middle, 0)).sort((a, b) => a.layer - b.layer)[0];
    const made: PoseArms = { Left: null, Right: null, torso: torso?.layer ?? null, head: head ? head.layer : null, length };
    for (const side of SIDES) if (arms[side].length) made[side] = { side, tracks: [...arms[side].map(({ role, runs }): Track => ({ role, runs })), ...extras.filter((extra) => extra.side === side).map(({ run }): Track => ({ role: "Extra", runs: [run] }))] };
    const parts = count(made);
    if (parts > top) { top = parts; best = made; }
    if (parts >= 6) break;
  }
  return best;
}

/** The arm's parts on one frame, from the shoulder outwards (a part drawn otherwise there, or not at all, is left out). */
export function armPartsAt(arm: Arm, timeline: Timeline, frame: number): ArmPart[] {
  return ARM_ROLES.flatMap((role) => arm.tracks.filter((track) => track.role === role).flatMap((track): ArmPart[] => {
    const run = track.runs.find((r) => frame >= r.from && frame < r.to), element = run && resolveElements(timeline.layers[run.layer], frame)[run.el];
    if (!run || element?.k !== "instance") return [];
    const [x, y] = apply(element.m, element.pivot);
    return [{ role, layer: run.layer, el: run.el, item: element.item, element, x, y }];
  }));
}
/** The layers the arm is on at any time (from `frame` on). */
export const layersOf = (arm: Arm, frame = 0): number[] => [...new Set(arm.tracks.flatMap((track) => track.runs.filter((run) => run.to > frame).map((run) => run.layer)))];

// ---------- the movement, taken out of its pose
/** 0: in front of head and body; 1: in front of the body; 2: behind it. */
type Level = 0 | 1 | 2;
const levelOf = (layer: number, { torso, head }: { torso: number | null; head: number | null }): Level => (torso != null && layer > torso ? 2 : head != null && layer > head ? 1 : head == null ? 1 : 0);
/** One part's keyframes while it is on one level; `order`: its layer in its own pose (upper first). */
/** `tie`: the part it goes with (an Extra: the one it is nearest to). */
export type Strip = { role: Track["role"]; tie: ArmRole; level: Level; order: number; keys: Keyframe[] };
/** The part an Extra goes with: the one whose joint is nearest when it comes up. */
function tieOf(track: Track, arm: Arm, timeline: Timeline): ArmRole {
  if (track.role !== "Extra") return track.role;
  const run = track.runs[0], element = run && resolveElements(timeline.layers[run.layer], run.from)[run.el], at = element && jointOf(element);
  const parts = run ? armPartsAt(arm, timeline, run.from) : [];
  return (at && parts.sort((a, b) => far([a.x, a.y], at) - far([b.x, b.y], at))[0]?.role) || "Hand";
}
/** Only those parts of the arm (and the Extras that go with them). */
const partsOnly = (arm: Arm, timeline: Timeline, roles: ArmRole[]): Arm => ({ ...arm, tracks: arm.tracks.filter((track) => roles.includes(tieOf(track, arm, timeline))) });
const still = (k: Keyframe): Keyframe => ({ ...k, tween: undefined, ease: undefined, rotate: undefined, morph: undefined });
const blank = (i: number, d: number): Keyframe => ({ i, d, elements: [] });

/** The arm's keyframes as its pose has them, a strip for each part and level. */
export function movementOf(timeline: Timeline, arm: Arm, body: { torso: number | null; head: number | null }): Strip[] {
  const strips = new Map<string, Strip>();
  arm.tracks.forEach((track, n) => {
    const tie = tieOf(track, arm, timeline);
    for (const run of track.runs) {
      const level = levelOf(run.layer, body), id = `${n}|${level}`;
      const strip = strips.get(id) ?? strips.set(id, { role: track.role, tie, level, order: run.layer, keys: [] }).get(id)!;
      const layer = timeline.layers[run.layer], keys = layer.frames.filter((k) => k.i < run.to && k.i + k.d > run.from);
      keys.forEach((k, i) => {
        const element = k.elements[run.el];
        const key: Keyframe = { ...k, elements: element ? [element] : [], label: undefined, sound: undefined, parentRig: undefined };
        // (The tween into a keyframe where the part is gone has nothing to go to.)
        const next = keys[i + 1];
        strip.keys.push(next && next.i === k.i + k.d ? { ...key, morph: k.elements.length === 1 ? k.morph : undefined } : still(key));
      });
    }
  });
  return [...strips.values()].map((strip) => ({ ...strip, keys: strip.keys.sort((a, b) => a.i - b.i) }));
}

// ---------- placing the movement
/** The layer's keyframes before `frame`, showing exactly what they showed (a tween running past it ends on the frame before). */
function keysBefore(layer: Layer, frame: number): Keyframe[] {
  if (frame <= 0) return [];
  const state = layerStateAt(layer, frame - 1);
  let cut = layer;
  if (state?.key.tween && state.next && state.offset > 0) {
    const { key } = state, ease = easeFunction(key.ease);
    // An eased or turning tween cut short would run differently: its frames are kept one by one.
    if (key.rotate || [0.2, 0.5, 0.8].some((t) => Math.abs(ease(t) - t) > 1e-4)) {
      const each = Array.from({ length: frame - key.i }, (_, n): Keyframe => still({ ...key, label: n ? undefined : key.label, sound: n ? undefined : key.sound, i: key.i + n, d: 1, elements: resolveElements(layer, key.i + n) }));
      return [...layer.frames.filter((k) => k.i < key.i), ...each];
    }
    cut = insertKeyframe(layer, frame - 1);
  }
  return cut.frames.filter((k) => k.i < frame).map((k) => {
    const d = Math.min(k.d, frame - k.i);
    return k.i + d === frame ? still({ ...k, d }) : { ...k, d };
  });
}

/** The strip's keyframes from `frame` on, placed by `T` and marked `as` its part of the arm, empty where it has none; what shows on its pose's last frame is held to `length`. */
function placedKeys(keys: Keyframe[], sourceLength: number, frame: number, T: Matrix, length: number, as: string): Keyframe[] {
  const s = T[0], out: Keyframe[] = [];
  let at = frame;
  for (const key of keys) {
    if (key.i >= sourceLength) break;
    const i = key.i + frame;
    if (i > at) out.push(blank(at, i - at));
    const elements = key.elements.map((element) => {
      const { swapLinked: _linked, group: _group, ...own } = element as InstanceElement & { group?: string };
      const m = own.m;
      return { ...own, armPart: as, m: [s * m[0], s * m[1], s * m[2], s * m[3], s * m[4] + T[4], s * m[5] + T[5]] as Matrix } as FlaElement;
    });
    const d = Math.min(key.d, sourceLength - key.i);
    // (A shape tween draws from its own points.)
    const move = (x: number, y: number): [number, number] => [s * x + T[4], s * y + T[5]];
    const morph = key.morph?.map((seg) => ({ ...seg, a: move(...seg.a), b: move(...seg.b), curves: seg.curves.map((c) => [c[0], ...move(c[1], c[2]), ...move(c[3], c[4]), ...move(c[5], c[6]), ...move(c[7], c[8])]) }));
    out.push({ ...key, i, d, elements, ...(morph ? { morph } : {}) });
    at = i + d;
  }
  if (at < length) {
    const last = out[out.length - 1];
    if (last && at === frame + sourceLength) out[out.length - 1] = still({ ...last, d: length - last.i });
    else out.push(blank(at, length - at));
  }
  return out;
}

/** The arm's parts taken off its layers from `frame` on; what else those layers hold stays. */
function clearedFrom(layers: Layer[], arm: Arm, frame: number, length: number): Layer[] {
  const out = layers.slice();
  for (const index of layersOf(arm, frame)) {
    const runs = arm.tracks.flatMap((track) => track.runs.filter((run) => run.layer === index && run.to > frame));
    const cut = insertKeyframe(out[index], frame);
    const after = cut.frames.filter((k) => k.i >= frame).map((k) => {
      const gone = new Set(runs.filter((run) => k.i < run.to && k.i + k.d > run.from).map((run) => run.el));
      return gone.size ? { ...k, elements: k.elements.filter((_, e) => !gone.has(e)) } : k;
    });
    const tail = after.some((k) => k.elements.length) ? after.map((k, i) => (after[i + 1]?.elements.length === k.elements.length ? k : still(k))) : [blank(frame, length - frame)];
    out[index] = { ...out[index], frames: [...keysBefore(out[index], frame), ...tail] };
  }
  return out;
}

/**
 * The pose with its arm replaced from `frame` on by the movement `strips`. `T`: from the source pose's space to this one's (size and
 * shoulder). Each strip goes on a layer of the arm on the same side of the body and head, in the source's order, else on a new one: layers
 * are not dragged past each other, which would change what their names stand for. `picks`: where the arm's parts are on `frame`.
 */
export function swapArmMovement(target: Timeline, arms: PoseArms, side: Side, strips: Strip[], { frame, T, sourceLength, roles = ARM_ROLES }: { frame: number; T: Matrix; sourceLength: number; /** The parts replaced. */ roles?: ArmRole[] }): { timeline: Timeline; picks: Place[] } {
  target = markArms(target, arms);
  const arm = partsOnly(arms[side]!, target, roles), before = lengthOf(target.layers), length = Math.max(before, frame + sourceLength);
  // The pose made longer: what ran to its end is held on to the new one.
  let layers: Layer[] = clearedFrom(target.layers.map((layer) => {
    const last = layer.frames[layer.frames.length - 1];
    if (length === before || layer.type === "folder" || !last || last.i + last.d !== before) return layer;
    return { ...layer, frames: [...layer.frames.slice(0, -1), { ...last, d: length - last.i }] };
  }), arm, frame, length);
  // Each layer is followed by its first number: new layers push the others down.
  const ids = layers.map((_, i) => i);
  const where = (id: number | null) => (id == null ? null : ids.indexOf(id));
  const own = layersOf(arm), home = new Map<Track["role"], number>();
  for (const track of arm.tracks) if (track.runs.length && !home.has(track.role)) home.set(track.role, (track.runs.find((run) => run.to > frame) ?? track.runs[0]).layer);
  const free = new Set(own.filter((id) => !layers[id].locked && !layers[id].frames.some((k) => k.i + k.d > frame && k.elements.length)));
  const placed: Array<{ role: Track["role"]; id: number }> = [];
  for (const level of [0, 1, 2] as Level[]) {
    let above = -1; // where the last strip of this level went: the next one goes below it
    for (const strip of strips.filter((s) => s.level === level).sort((a, b) => a.order - b.order)) {
      const keys = placedKeys(strip.keys, sourceLength, frame, T, length, `${side} ${strip.role}`);
      const torso = where(arms.torso), head = where(arms.head);
      const name = layers[where(home.get(strip.role) ?? own[0])!].name;
      const fits = strip.role === "Extra" ? [] : [...free].filter((id) => levelOf(where(id)!, { torso, head }) === level && where(id)! > above)
        .sort((a, b) => Number(layers[where(b)!].name === name) - Number(layers[where(a)!].name === name) || where(a)! - where(b)!);
      if (fits.length) {
        const id = fits[0], at = where(id)!;
        free.delete(id);
        layers = layers.map((layer, i) => (i === at ? { ...layer, frames: [...keysBefore(layer, frame), ...keys] } : layer));
        placed.push({ role: strip.role, id });
        above = at;
        continue;
      }
      const at = above >= 0 ? above + 1 : level === 2 ? torso! + 1 : level === 0 ? head! : head != null && (torso == null || head < torso) ? head + 1 : torso ?? 0;
      layers = insertLayer(layers, at, { name, fileName: "", type: "normal", parent: null, hidden: false, frames: [...(frame > 0 ? [blank(0, frame)] : []), ...keys] });
      const id = ids.length;
      ids.splice(at, 0, id);
      placed.push({ role: strip.role, id });
      above = at;
    }
  }
  const picks = ARM_ROLES.flatMap((role) => placed.filter((p) => p.role === role).map((p) => where(p.id)!).filter((at) => layerStateAt(layers[at], frame)?.key.elements.length).map((layer) => ({ layer, el: 0 })));
  return { timeline: { ...target, layers, length }, picks };
}

// ---------- a part of an arm: joined to the rest on every frame
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
type Mounts = Partial<Record<ArmRole, Matrix[]>>;
/**
 * What each part is moved by on each frame (0: the frame swapped at) when only `picked` come from the other pose. A new part hangs on the
 * pose's own joint, turned as in its own pose; the pose's own part after a new one hangs on the new joint and keeps its angle to the part
 * before it. Parts of the same pose next to each other move together.
 */
function mountsOf(target: { timeline: Timeline; arm: Arm }, source: { timeline: Timeline; arm: Arm }, picked: ArmRole[], { frame, T, length }: { frame: number; T: Matrix; length: number }): Mounts {
  const joints = ({ timeline, arm }: { timeline: Timeline; arm: Arm }, from: number) => {
    const last = lengthOf(timeline.layers) - 1;
    return Array.from({ length }, (_, f) => { const parts = armPartsAt(arm, timeline, Math.min(last, from + f)); return Object.fromEntries(parts.map((part) => [part.role, [part.x, part.y]])) as Partial<Record<ArmRole, Point>>; });
  };
  const ours = joints(target, frame), theirs = joints(source, 0), out: Mounts = {};
  let before: ArmRole | null = null;
  for (const role of ARM_ROLES) {
    if (!target.arm.tracks.some((track) => track.role === role)) continue;
    const isNew = picked.includes(role), prev: ArmRole | null = before;
    if (!prev) out[role] = Array.from({ length }, () => (isNew ? T : IDENTITY));
    else if (picked.includes(prev) === isNew) out[role] = out[prev];
    else {
      const list = Array.from({ length }, (_, f): Matrix | null => {
        const A = out[prev]![f], a = ours[f][role], b = theirs[f][role];
        if (isNew) { if (!a || !b) return null; const at = apply(A, a); return [T[0], 0, 0, T[0], at[0] - T[0] * b[0], at[1] - T[0] * b[1]]; }
        const c = theirs[f][prev], d = ours[f][prev];
        if (!a || !b || !c || !d) return null;
        const at = apply(A, b), root = apply(A, c), turned = Math.atan2(at[1] - root[1], at[0] - root[0]) - Math.atan2(a[1] - d[1], a[0] - d[0]);
        const cos = Math.cos(turned), sin = Math.sin(turned);
        return [cos, sin, -sin, cos, at[0] - (cos * a[0] - sin * a[1]), at[1] - (sin * a[0] + cos * a[1])];
      });
      // (A hand that is a loose drawing for a moment has no joint: as on the frame before.)
      for (let f = 1; f < length; f += 1) list[f] ??= list[f - 1];
      for (let f = length - 2; f >= 0; f -= 1) list[f] ??= list[f + 1];
      out[role] = list.map((m) => m ?? (isNew ? T : IDENTITY));
    }
    before = role;
  }
  return out;
}
const close = (a: FlaElement, b: FlaElement) => [0, 1, 2, 3].every((i) => Math.abs(a.m[i] - b.m[i]) < 0.004) && Math.hypot(a.m[4] - b.m[4], a.m[5] - b.m[5]) < 0.6
  && Math.abs(((a as InstanceElement).alpha ?? 1) - ((b as InstanceElement).alpha ?? 1)) < 0.01;
/**
 * The keyframes of one part moved by `by` frame by frame. A tween that still runs the same stays as it is; else keyframes are added, only as
 * many as it takes to keep the joint closed. `shown`: the frames it shows on this layer.
 */
function movedKeys(keys: Keyframe[], by: Matrix[], shown: (frame: number) => boolean): Keyframe[] {
  const length = by.length, full: Keyframe[] = [];
  for (const key of keys) {
    const at = full.length ? full[full.length - 1].i + full[full.length - 1].d : 0;
    if (key.i > at) full.push(blank(at, key.i - at));
    full.push(key);
  }
  const layer = { name: "", type: "normal", parent: null, hidden: false, frames: full } as unknown as Layer;
  const cuts = [...new Set([0, length, ...full.map((k) => k.i), ...full.map((k) => k.i + k.d), ...by.flatMap((_, f) => (f && shown(f) !== shown(f - 1) ? [f] : []))])].filter((f) => f >= 0 && f <= length).sort((a, b) => a - b);
  const kept = new Map<number, FlaElement[]>();
  const at = (f: number): FlaElement[] => {
    let found = kept.get(f);
    if (!found) {
      const split = layerStateAt(layer, f) ? insertKeyframe(layer, f).frames.find((k) => k.i === f) : undefined;
      // (A shape tween split in the middle: what it shows there.)
      const elements = layerStateAt(layer, f)?.key.tween === "shape" ? resolveElements(layer, f) : split?.elements ?? [];
      kept.set(f, found = elements.map((el) => ({ ...el, m: times(by[f], el.m) }) as FlaElement));
    }
    return found;
  };
  const alike = (a: number, b: number) => { const [p, q] = [at(a), at(b)]; return p.length === 1 && q.length === 1 && p[0].k === "instance" && q[0].k === "instance" && p[0].item === q[0].item; };
  const still0 = (a: number, b: number) => { for (let f = a + 1; f < b; f += 1) if (at(f).length !== at(a).length || !at(f).every((el, i) => close(el, at(a)[i]))) return false; return true; };
  const runs = (key: Keyframe, to: number) => {
    const pair = { ...layer, frames: [key, { i: to, d: 1, elements: at(to) }] };
    for (let f = key.i + 1; f < to; f += 1) { const [el] = resolveElements(pair, f), want = at(f)[0]; if (!el || !want || !close(el, want)) return false; }
    return true;
  };
  const out: Keyframe[] = [];
  for (let c = 0; c + 1 < cuts.length; c += 1) {
    const a = cuts[c], b = cuts[c + 1], key = layerStateAt(layer, a)?.key;
    if (!key || !key.elements.length || !shown(a)) { out.push(blank(a, b - a)); continue; }
    const goesOn = b < length && shown(b) && Boolean(layerStateAt(layer, b)?.key.elements.length), whole = key.i === a && key.i + key.d === b;
    if (key.tween === "shape" && key.morph && whole && goesOn) {
      const from = by[a], to = by[b], p = (m: Matrix, x: number, y: number) => apply(m, [x, y]);
      out.push({ ...key, elements: at(a), morph: key.morph.map((seg) => ({ ...seg, a: p(from, ...seg.a), b: p(to, ...seg.b), curves: seg.curves.map((v) => [v[0], ...p(from, v[1], v[2]), ...p(from, v[3], v[4]), ...p(to, v[5], v[6]), ...p(to, v[7], v[8])]) })) });
      continue;
    }
    const plain = (i: number, d: number): Keyframe => ({ i, d, elements: at(i) });
    if (still0(a, b)) { out.push(plain(a, b - a)); continue; }
    if (at(a)[0]?.k !== "instance") {
      for (let f = a; f < b;) { let to = f + 1; while (to < b && still0(f, to + 1)) to += 1; out.push(plain(f, to - f)); f = to; }
      continue;
    }
    const tweened: Keyframe = { ...plain(a, b - a), tween: "motion", ease: key.ease, rotate: key.rotate };
    if (key.tween === "motion" && whole && goesOn && alike(a, b) && runs(tweened, b)) { out.push(tweened); continue; }
    const end = goesOn && alike(a, b) ? b : b - 1;
    for (let f = a; f < b;) {
      if (still0(f, b)) { out.push(plain(f, b - f)); break; }
      let to = end;
      while (to > f + 1 && !runs({ ...plain(f, to - f), tween: "motion" }, to)) to = f + Math.ceil((to - f) / 2);
      out.push({ ...plain(f, to - f), tween: "motion" });
      f = to;
    }
  }
  return out;
}

/**
 * The pose with only `picked` of its arm replaced from `frame` on. `strips`: the other pose's movement (movementOf), its drawings brought into
 * this file. When that is all the arm has, it is the plain whole-arm swap; else every part from the first new one on is joined up again.
 */
export function swapArmParts(target: Timeline, arms: PoseArms, side: Side, picked: ArmRole[], strips: Strip[], source: { timeline: Timeline; arms: PoseArms; length: number }, { frame, T }: { frame: number; T: Matrix }): Timeline {
  const arm = arms[side]!, theirArm = source.arms[side]!, own = ARM_ROLES.filter((role) => arm.tracks.some((track) => track.role === role));
  const news = strips.filter((strip) => picked.includes(strip.tie));
  if (own.every((role) => picked.includes(role))) return swapArmMovement(target, arms, side, news, { frame, T, sourceLength: source.length }).timeline;
  const before = lengthOf(target.layers), length = Math.max(before - frame, source.length);
  const mounts = mountsOf({ timeline: target, arm }, { timeline: source.timeline, arm: theirArm }, picked, { frame, T, length });
  const changed = own.slice(own.findIndex((role) => picked.includes(role)));
  // What shows on a pose's last frame is held to the end (its symbols play on).
  const held = (keys: Keyframe[], end: number): Keyframe[] => keys.map((key, i) => (i === keys.length - 1 && key.i + key.d >= end && end < length ? { ...key, d: length - key.i, tween: undefined, ease: undefined, rotate: undefined, morph: undefined } : key));
  const always = () => true;
  const out: Strip[] = news.map((strip) => ({ ...strip, keys: movedKeys(held(strip.keys, source.length), mounts[strip.tie] ?? Array.from({ length }, () => T), always) }));
  // The pose's own parts further out go along, in front of or behind the body as the new pose's part there is.
  const levels = movementOf(source.timeline, theirArm, source.arms);
  for (const role of changed.filter((one) => !picked.includes(one))) for (const strip of joinedStrips(movementOf(target, partsOnly(arm, target, [role]), arms))) {
    const keys = strip.keys.some((k) => k.i < frame && k.i + k.d > frame) ? insertKeyframe({ frames: strip.keys } as Layer, frame).frames : strip.keys;
    const later = held(keys.filter((k) => k.i >= frame).map((k) => ({ ...k, i: k.i - frame })), before - frame);
    if (!later.length) continue;
    const theirs = levels.filter((one) => one.role === role), levelAt = (f: number): Level => theirs.find((one) => one.keys.some((k) => { const t = Math.min(f, source.length - 1); return t >= k.i && t < k.i + k.d && k.elements.length; }))?.level ?? strip.level;
    for (const level of [...new Set(Array.from({ length }, (_, f) => levelAt(f)))]) {
      out.push({ ...strip, level, order: theirs.find((one) => one.level === level)?.order ?? strip.order, keys: movedKeys(later, mounts[role]!, (f) => levelAt(f) === level) });
    }
  }
  return swapArmMovement(target, arms, side, out, { frame, T: IDENTITY, sourceLength: length, roles: changed }).timeline;
}
/** One part's strips put together (it is on one level at a time), Extras left as they are. */
function joinedStrips(strips: Strip[]): Strip[] {
  const main = strips.filter((strip) => strip.role !== "Extra");
  return [...(main.length ? [{ ...main[0], keys: main.flatMap((strip) => strip.keys).sort((a, b) => a.i - b.i) }] : []), ...strips.filter((strip) => strip.role === "Extra")];
}

/**
 * From the source pose's space to the open one's: sized by the two poses' sizes on the stage (times `size`, for another character's arm),
 * the source's shoulder put on this one's.
 */
export function armTransform(from: { doc: FlaDocument; poseItem: string; arm: ArmPart[] }, to: { doc: FlaDocument; poseItem: string; arm: ArmPart[] }, size = 1): Matrix {
  const joint = ARM_ROLES.find((role) => from.arm.some((p) => p.role === role) && to.arm.some((p) => p.role === role));
  const a = from.arm.find((p) => p.role === joint)!, b = to.arm.find((p) => p.role === joint)!;
  const k = (size * poseScale(from.doc, from.poseItem)) / poseScale(to.doc, to.poseItem);
  return [k, 0, 0, k, b.x - k * a.x, b.y - k * a.y];
}

/**
 * How far the upper arm's drawing goes on past its joint, away from the elbow (0: no upper arm). Characters are drawn with the joint higher or
 * lower in the shoulder: another one's arm is put with its top where this one's is, or the sleeve stands up over the shoulder.
 */
export function shoulderTop(arm: ArmPart[], measure: Measure): number {
  const upper = arm.find((part) => part.role === "Shoulder"), elbow = arm.find((part) => part.role === "Wrist"), box = upper && measure(upper.element);
  if (!upper || !elbow || !box) return 0;
  const m = upper.element.m, [px, py] = upper.element.pivot, [ex, ey] = undo(m, [elbow.x, elbow.y]);
  const past = Math.abs(ey - py) >= Math.abs(ex - px) ? (ey > py ? py - box.y : box.y + box.h - py) * Math.hypot(m[2], m[3]) : (ex > px ? px - box.x : box.x + box.w - px) * Math.hypot(m[0], m[1]);
  return Math.max(0, past);
}

/**
 * "Without Animation": the placement each new drawing needs so it lies where the old one does, joint to joint, and the movement carries on.
 * For each part of `now` (the pose's arm on the frame shown), its new matrix: the source drawing turned so that it points from its joint to
 * the next one as the old part does (the hand turns with the forearm), sized to reach it (within a quarter), its joint on the old joint.
 */
export function refit(now: ArmPart[], source: ArmPart[], size: number): Matrix[] {
  let turn = 0, grow = 1;
  return now.map((part, i) => {
    const from = source[i], next = now[i + 1], theirNext = source[i + 1];
    if (next && theirNext) {
      const a = [next.x - part.x, next.y - part.y], b = [theirNext.x - from.x, theirNext.y - from.y];
      const long = Math.hypot(a[0], a[1]), short = Math.hypot(b[0], b[1]) * size;
      if (long > 1 && short > 1) {
        turn = Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]);
        grow = Math.min(1.25, Math.max(0.8, long / short));
      }
    } else grow = 1;
    const c = Math.cos(turn) * size * grow, s = Math.sin(turn) * size * grow, m = from.element.m;
    const lin = [c * m[0] - s * m[1], s * m[0] + c * m[1], c * m[2] - s * m[3], s * m[2] + c * m[3]];
    const [px, py] = from.element.pivot;
    return [lin[0], lin[1], lin[2], lin[3], part.x - (lin[0] * px + lin[2] * py), part.y - (lin[1] * px + lin[3] * py)] as Matrix;
  });
}

/**
 * "Without Animation" over the whole pose: for every symbol an arm part is drawn with, on every layer it is on, how the first one stands
 * (`was`) and where the new drawing goes there (`placed`), each worked out on a frame it shows on: hanging down behind the body, an arm is
 * other symbols than in front of it. The frame shown comes first. `part`: which of `now` / `source`.
 */
export function refitAll(timeline: Timeline, arm: Arm, now: ArmPart[], source: ArmPart[], size: number, frame: number): Array<Place & { part: number; item: string; frame: number; was: Matrix; placed: Matrix }> {
  const out: ReturnType<typeof refitAll> = [], done = new Set<string>();
  const starts = arm.tracks.flatMap((track) => track.runs.flatMap((run) => timeline.layers[run.layer].frames.filter((k) => k.i >= run.from && k.i < run.to).map((k) => k.i)));
  for (const at of [frame, ...[...new Set(starts)].sort((a, b) => a - b)]) {
    const here = at === frame ? now : armPartsAt(arm, timeline, at).filter((part) => now.some((p) => p.role === part.role));
    if (here.every((part) => done.has(`${part.layer}|${part.item}`))) continue;
    const from = here.map((part) => source[now.findIndex((p) => p.role === part.role)]), placed = refit(here, from, size);
    here.forEach((part, i) => {
      const id = `${part.layer}|${part.item}`;
      if (done.has(id)) return;
      done.add(id);
      out.push({ part: source.indexOf(from[i]), layer: part.layer, el: part.el, item: part.item, frame: at, was: part.element.m, placed: placed[i] });
    });
  }
  return out;
}

// ---------- the panel's cards
/** `arms`: of the source pose; `parts`: each arm's parts on its first frame, all of them. */
export type ArmPick = { source: NativeLoaded; poseItem: string; arms: PoseArms; parts: Partial<Record<Side, ArmPart[]>>; length: number };
export type ArmCard = { key: string; label: string; character: string; characterId: string; thumb: string | null; note?: string; current?: boolean; player?: SwapPlayer; pick?: ArmPick };

const FADED = 0.18;
/** The pose in two: only the parts of `arm`, and everything but them (each with all the layers, so layer numbers stay as they are). */
function split(timeline: Timeline, arm: Arm): { front: Timeline; rest: Timeline } {
  const runs = arm.tracks.flatMap((track) => track.runs);
  const part = (mine: boolean): Timeline => ({ ...timeline, layers: timeline.layers.map((layer, li) => {
    const here = runs.filter((run) => run.layer === li);
    if (!here.length) return mine ? { ...layer, frames: [] } : layer;
    const frames = layer.frames.map((k) => ({ ...k, elements: k.elements.filter((_, e) => here.some((run) => run.el === e && k.i < run.to && k.i + k.d > run.from) === mine) }));
    return { ...layer, frames: frames.map((k, i) => (frames[i + 1]?.elements.length === k.elements.length ? k : still(k))) };
  }) });
  return { front: part(true), rest: part(false) };
}

/** The frame on which the arms are furthest from how they start: the card's still picture, so the gesture is seen at a glance. */
function gestureFrame(timeline: Timeline, arms: Arm[], length: number): number {
  const starts = arms.map((arm) => armPartsAt(arm, timeline, 0));
  let best = 0, most = 0;
  for (let frame = 1; frame < length; frame += 1) {
    const moved = arms.reduce((all, arm, i) => all + armPartsAt(arm, timeline, frame).reduce((sum, part) => { const from = starts[i].find((p) => p.role === part.role); return sum + (from ? Math.hypot(part.x - from.x, part.y - from.y) : 0); }, 0), 0);
    if (moved > most) { most = moved; best = frame; }
  }
  return best;
}

/** The parts moving, the rest of the body faint behind them, framed round everywhere they go. */
function armPlayer(renderer: NativeRenderer, doc: FlaDocument, timeline: Timeline, arm: Arm, length: number): { player: SwapPlayer; picture: (frame: number) => string | null } {
  const { front, rest } = split(timeline, arm);
  let box: { x: number; y: number; w: number; h: number } | null | undefined;
  const around = () => {
    if (box !== undefined) return box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const step = Math.max(1, Math.ceil(length / 12));
    for (let f = 0; f < length; f += step) {
      const b = inkBox((ctx) => renderer.drawTimeline(ctx as unknown as CanvasRenderingContext2D, front, f), true);
      if (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    }
    box = x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
    return box;
  };
  let faint: HTMLCanvasElement | null = null;
  const draw = (canvas: HTMLCanvasElement, frame: number) => {
    const ctx = canvas.getContext("2d")!, area = around();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!area) return;
    const pad = 0.12, s = Math.min((canvas.width * (1 - pad * 2)) / area.w, (canvas.height * (1 - pad * 2)) / area.h);
    const place: Matrix = [s, 0, 0, s, canvas.width / 2 - (area.x + area.w / 2) * s, canvas.height / 2 - (area.y + area.h / 2) * s];
    faint = faint || document.createElement("canvas");
    faint.width = canvas.width; faint.height = canvas.height;
    const behind = faint.getContext("2d")!;
    behind.setTransform(...place);
    renderer.drawTimeline(behind, rest, frame % length);
    ctx.globalAlpha = FADED;
    ctx.drawImage(faint, 0, 0);
    ctx.globalAlpha = 1;
    ctx.setTransform(...place);
    renderer.drawTimeline(ctx, front, frame % length);
  };
  return {
    player: { length, fps: doc.fps || 24, draw },
    picture: (frame) => {
      if (!around()) return null;
      const canvas = document.createElement("canvas");
      canvas.width = 200; canvas.height = 260;
      draw(canvas, frame);
      return canvas.toDataURL("image/png");
    },
  };
}

/** The wanted parts of a pose with their moving card; kept for as long as the pose's file is, so the Swap panel and the Library make each only once. */
type ArmFound = { thumb: string | null; player: SwapPlayer; pick: ArmPick };
const armsKept = new WeakMap<NativeRenderer, Map<string, PoseArms>>();
const cardsKept = new WeakMap<NativeRenderer, Map<string, ArmFound>>();
const keptIn = <T>(store: WeakMap<NativeRenderer, Map<string, T>>, renderer: NativeRenderer, key: string, make: () => T): T => {
  const map = store.get(renderer) ?? store.set(renderer, new Map()).get(renderer)!;
  if (!map.has(key)) map.set(key, make());
  return map.get(key)!;
};
const poseArms = (source: NativeLoaded, poseItem: string, names: RigNames, back: boolean): PoseArms => keptIn(armsKept, source.renderer, poseKey(poseItem, names, back),
  () => findArms((item) => source.doc.symbols.get(item)?.timeline, poseItem, names, (element) => ownBoxCached(source.renderer, element), { back }));
const poseKey = (poseItem: string, names: RigNames, back: boolean) => `${poseItem}\n${back}\n${JSON.stringify(names)}`;
/** `need`: the parts the pose must have (the open pose's own arm, so that what is swapped in part can be joined to the rest). */
function armOfPose(source: NativeLoaded, poseItem: string, names: RigNames, back: boolean, want: ArmWant, need: ArmWant): ArmFound | null {
  const timeline = source.doc.symbols.get(poseItem)?.timeline;
  if (!timeline) return null;
  const arms = poseArms(source, poseItem, names, back), sides = SIDES.filter((side) => want[side]?.length), parts: ArmPick["parts"] = {};
  for (const side of sides) {
    const here = arms[side] ? armPartsAt(arms[side]!, timeline, 0) : [];
    if (![...wantedRoles(want, side), ...wantedRoles(need, side)].every((role) => here.some((part) => part.role === role))) return null;
    parts[side] = here;
  }
  if (!sides.length) return null;
  return keptIn(cardsKept, source.renderer, `${wantKey(want)}\n${poseKey(poseItem, names, back)}`, () => {
    const shown = sides.map((side) => partsOnly(arms[side]!, timeline, wantedRoles(want, side)));
    const { player, picture } = armPlayer(source.renderer, source.doc, timeline, { side: sides[0], tracks: shown.flatMap((arm) => arm.tracks) }, arms.length);
    return { thumb: picture(gestureFrame(timeline, shown, arms.length)), player, pick: { source, poseItem, arms, parts, length: arms.length } };
  });
}
const pause = () => new Promise((done) => setTimeout(done, 0));

/**
 * How far a character's arms reach (shoulder to elbow to wrist, as big as its poses are on their stage): the middle one of all its poses,
 * so that an arm drawn short (a hand on the lap, seen from the front) does not count. Null: no pose with a whole arm.
 */
export async function armReach(character: Html5CharacterLibraryCharacter, namesFor: SwapContext["namesFor"]): Promise<number | null> {
  const all: number[] = [];
  for (const loaded of await Promise.all(character.actions.map(async (action) => ({ action, pose: await poseLoadOf(action) })))) {
    const { action, pose } = loaded, timeline = pose?.source.doc.symbols.get(pose.pose.item)?.timeline;
    if (!pose || !timeline) continue;
    const arms = poseArms(pose.source, pose.pose.item, namesFor(character.id, action.id), isBackView(action.actionName)), k = poseScale(pose.source.doc, pose.pose.item);
    for (const side of SIDES) {
      const parts = arms[side] ? armPartsAt(arms[side]!, timeline, 0) : [], at = ARM_ROLES.map((role) => parts.find((part) => part.role === role));
      if (at.every(Boolean)) all.push(k * (Math.hypot(at[0]!.x - at[1]!.x, at[0]!.y - at[1]!.y) + Math.hypot(at[1]!.x - at[2]!.x, at[1]!.y - at[2]!.y)));
    }
  }
  return all.sort((a, b) => a - b)[Math.floor(all.length / 2)] || null;
}

/**
 * One card for each pose of the character that has the parts wanted, showing just those, handed to `show` as they are found. `inUse`: the
 * pose open now and the symbols those parts are (its card is marked while they are still its own); null: another character's poses.
 */
export async function findArmSwaps(context: SwapContext, character: Html5CharacterLibraryCharacter, want: ArmWant, need: ArmWant,
  inUse: { actionId: string; items: string[] } | null, show: (cards: ArmCard[], busy: boolean) => void, stopped: () => boolean): Promise<void> {
  const cards: ArmCard[] = [];
  const tell = (busy: boolean) => { if (!stopped()) show([...cards], busy); };
  for (const action of character.actions) {
    if (stopped()) return;
    const loaded = await poseLoadOf(action);
    if (!loaded || stopped()) continue;
    const found = armOfPose(loaded.source, loaded.pose.item, context.namesFor(character.id, action.id), isBackView(action.actionName), want, need);
    if (!found) continue;
    const current = inUse != null && action.id === inUse.actionId && SIDES.every((side) => wantedRoles(want, side).every((role) => inUse.items.includes(found.pick.parts[side]!.find((part) => part.role === role)!.item)));
    cards.push({ key: `${character.id}:${action.id}`, label: action.actionName, character: character.name, characterId: character.id, ...found, current, note: current ? "In use" : undefined });
    tell(true);
    await pause();
  }
  tell(false);
}

/** A movement of the Library: the parts wanted, as they move in one pose. */
export type ArmMovement = ArmCard & { want: ArmWant; pick: ArmPick };
/**
 * "From other Characters" for the parts wanted: one card for each other character: out of the pose called like the open one when it has
 * them, else its first pose with them (`pick` left out: none has). Handed to `show` as they are found.
 */
export async function findOtherArms(context: SwapContext, want: ArmWant, need: ArmWant, show: (cards: ArmCard[], busy: boolean) => void, stopped: () => boolean): Promise<void> {
  const cards: ArmCard[] = [], plain = (name: string) => name.trim().toLowerCase();
  const open = plain(context.character.actions.find((action) => action.id === context.actionId)?.actionName || "");
  for (const other of context.characters) {
    if (other.id === context.character.id || !other.actions.length) continue;
    let found: ArmFound | null = null;
    for (const action of [...other.actions].sort((a, b) => Number(plain(b.actionName) === open) - Number(plain(a.actionName) === open))) {
      if (stopped()) return;
      const loaded = await poseLoadOf(action);
      found = loaded && armOfPose(loaded.source, loaded.pose.item, context.namesFor(other.id, action.id), isBackView(action.actionName), want, need);
      if (found) break;
    }
    if (stopped()) return;
    cards.push({ key: `other:${other.id}`, label: other.name, character: other.name, characterId: other.id, ...(found ?? { thumb: other.actions[0].poseThumb?.url || other.actions[0].thumbUrl || null, note: "No matching part" }) });
    show([...cards], true);
    await pause();
  }
  if (!stopped()) show(cards, false);
}

/**
 * The Library's Movements: each of `wants` out of every pose, the character's own (the first of `characters`), then the others'. Handed to
 * `show` as they are found.
 */
export async function findArmMovements(namesFor: SwapContext["namesFor"], characters: Html5CharacterLibraryCharacter[], wants: ArmWant[], need: ArmWant, show: (list: ArmMovement[], busy: boolean) => void, stopped: () => boolean): Promise<void> {
  const list: ArmMovement[] = [];
  for (const character of characters) for (const action of character.actions) {
    if (stopped()) return;
    const loaded = await poseLoadOf(action);
    if (!loaded) continue;
    for (const want of wants) {
      if (stopped()) return;
      const found = armOfPose(loaded.source, loaded.pose.item, namesFor(character.id, action.id), isBackView(action.actionName), want, need);
      if (!found) continue;
      list.push({ key: `${wantKey(want)}:${character.id}:${action.id}`, want, label: action.actionName, character: character.name, characterId: character.id, ...found });
      show([...list], true);
      await pause();
    }
  }
  if (!stopped()) show(list, false);
}
